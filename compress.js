import sharp from 'sharp'
import minimist from 'minimist'
import fs from 'fs'
import path from 'path'
import readline from 'readline'
import chokidar from 'chokidar'
import { execSync } from 'child_process'

const args = minimist(process.argv.slice(2), {
  alias: {
    q: 'quality',
    f: 'format',
    w: 'width',
    i: 'input',
    o: 'output',
    h: 'help',
    m: 'keep-meta',
    I: 'interactive',
    a: 'analyze',
    W: 'watch',
    r: 'recursive',
    O: 'overwrite'
  }
})

const KNOWN_FLAGS = new Set([
  '_', 'q', 'quality', 'f', 'format', 'w', 'width',
  'i', 'input', 'o', 'output', 'h', 'help',
  'm', 'keep-meta', 'I', 'interactive',
  'a', 'analyze', 'W', 'watch',
  'r', 'recursive', 'O', 'overwrite'
])

const VALID_FORMATS = ['jpeg', 'jpg', 'png', 'webp', 'avif', 'tiff']

const inputDir    = path.resolve(args.input  || '.')
const outputDir   = path.resolve(args.output || './compressed')
const quality     = Number(args.quality) || 80
const format      = args.format || null
const width       = args.width  ? Number(args.width) : null
const keepMeta    = args['keep-meta']   || false
const interactive = args['interactive'] || false
const analyze     = args['analyze']     || false
const watchMode   = args['watch']       || false
const recursive   = args['recursive']   || false
const overwrite   = args['overwrite']   || false

const SUPPORTED = ['.jpg', '.jpeg', '.png', '.webp', '.avif', '.tiff']

const FORMAT_MAP = {
  jpg: 'jpeg', jpeg: 'jpeg', png: 'png',
  webp: 'webp', avif: 'avif', tiff: 'tiff'
}

const C = {
  reset  : '\x1b[0m',
  bold   : '\x1b[1m',
  dim    : '\x1b[2m',
  cyan   : '\x1b[36m',
  yellow : '\x1b[33m',
  green  : '\x1b[32m',
  gray   : '\x1b[90m',
  red    : '\x1b[31m',
}

function clr(color, text) { return `${C[color]}${text}${C.reset}` }

function printHelp() {
  const flag    = t => clr('green',  t)
  const section = t => clr('yellow', clr('bold', t))
  const def     = t => clr('dim',    t)
  const accent  = t => clr('cyan',   t)

  console.log(`
  ${accent('▸')} ${clr('bold', 'Image Compressor')}  ${clr('gray', 'compress images from the terminal')}

  ${section('USAGE')}
    compress ${clr('gray', '[options]')}

  ${section('OPTIONS')}
    ${flag('-q, --quality')}   ${clr('gray', '<1-100>')}  Compression quality          ${def('default: 80')}
    ${flag('-f, --format')}    ${clr('gray', '<fmt>')}    Output format                ${def('default: same as input')}
    ${flag('-w, --width')}     ${clr('gray', '<px>')}     Resize width, no enlarge     ${def('default: original')}
    ${flag('-i, --input')}     ${clr('gray', '<path>')}   Input folder                 ${def('default: current dir')}
    ${flag('-o, --output')}    ${clr('gray', '<path>')}   Output folder                ${def('default: ./compressed')}
    ${flag('-m, --keep-meta')}           Preserve EXIF metadata       ${def('default: stripped')}
    ${flag('-r, --recursive')}           Scan subfolders too
    ${flag('-O, --overwrite')}           Overwrite existing output files
    ${flag('-I, --interactive')}         Configure each image individually
    ${flag('-a, --analyze')}             Preview images without compressing
    ${flag('-W, --watch')}               Watch folder and compress on new images
    ${flag('-h, --help')}                Show this help message

  ${section('FORMATS')}
    ${['jpeg', 'png', 'webp', 'avif', 'tiff'].map(f => accent(f)).join('  ')}

  ${section('EXAMPLES')}
    ${clr('gray', 'compress')}
    ${clr('gray', 'compress -q 65 -f webp')}
    ${clr('gray', 'compress -f webp -w 1920')}
    ${clr('gray', 'compress -r')}
    ${clr('gray', 'compress -I')}
    ${clr('gray', 'compress -a')}
    ${clr('gray', 'compress -W')}
    ${clr('gray', 'compress -i ~/Photos -o ~/Photos/compressed')}
`)
}

function validateArgs() {
  const errors = []

  const unknown = Object.keys(args).filter(k => !KNOWN_FLAGS.has(k))
  if (unknown.length)
    errors.push(`Unknown flag(s): ${unknown.map(f => f.length > 1 ? `--${f}` : `-${f}`).join(', ')}`)

  if (args._.length)
    errors.push(`Unexpected argument(s): ${args._.join(', ')}`)

  if (args.quality !== undefined) {
    const q = Number(args.quality)
    if (isNaN(q) || q < 1 || q > 100)
      errors.push(`--quality must be a number between 1 and 100`)
  }

  if (args.format && !VALID_FORMATS.includes(args.format))
    errors.push(`--format "${args.format}" is invalid. Valid: ${VALID_FORMATS.join(', ')}`)

  if (args.width !== undefined) {
    const w = Number(args.width)
    if (isNaN(w) || w < 1)
      errors.push(`--width must be a positive number`)
  }

  if (errors.length) {
    errors.forEach(e => console.error(clr('red', `  ✗ ${e}`)))
    console.error(clr('gray', `\n  Run compress -h for usage.\n`))
    process.exit(1)
  }
}

function collectFiles(dir, baseDir = dir) {
  const results = []
  const entries = fs.readdirSync(dir, { withFileTypes: true })
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name)
    if (fullPath.startsWith(outputDir)) continue
    if (entry.isDirectory() && recursive) {
      results.push(...collectFiles(fullPath, baseDir))
    } else if (entry.isFile() && SUPPORTED.includes(path.extname(entry.name).toLowerCase())) {
      results.push({ file: entry.name, dir, subdir: path.relative(baseDir, dir) })
    }
  }
  return results
}

function resolveOutputPath(base, ext, subdir, usedPaths) {
  const outSubdir = path.join(outputDir, subdir)
  fs.mkdirSync(outSubdir, { recursive: true })

  let candidate = path.join(outSubdir, base + ext)
  let counter   = 1
  while (usedPaths.has(candidate)) {
    candidate = path.join(outSubdir, `${base}_${counter}${ext}`)
    counter++
  }
  usedPaths.add(candidate)
  return candidate
}

async function compressFile(inputPath, outputPath, opts) {
  let img = sharp(inputPath)

  if (opts.keepMeta) img = img.withMetadata()
  if (opts.width)    img = img.resize(opts.width, null, { withoutEnlargement: true })

  const ext            = path.extname(inputPath).toLowerCase().replace('.', '')
  const resolvedFormat = FORMAT_MAP[opts.format || ext] || 'jpeg'

  const formatOptions  = { quality: opts.quality }
  if (resolvedFormat === 'jpeg') formatOptions.mozjpeg = true
  if (resolvedFormat === 'webp') formatOptions.effort  = 6
  if (resolvedFormat === 'avif') formatOptions.effort  = 9

  await img.toFormat(resolvedFormat, formatOptions).toFile(outputPath)

  const inSize  = fs.statSync(inputPath).size
  const outSize = fs.statSync(outputPath).size
  const saved   = (((inSize - outSize) / inSize) * 100).toFixed(1)

  const label = path.relative(inputDir, inputPath)
  console.log(`  ${label}  ->  ${path.relative(outputDir, outputPath)}`)
  console.log(`     ${toKB(inSize)} KB  ->  ${toKB(outSize)} KB  (${saved}% smaller)\n`)

  return { inSize, outSize }
}

async function runAnalyze(entries) {
  console.log(`Found ${entries.length} image(s):\n`)
  console.log(`  ${'File'.padEnd(30)} ${'Format'.padEnd(8)} ${'Dimensions'.padEnd(14)} Size`)
  console.log(`  ${'─'.repeat(65)}`)
  for (const { file, dir } of entries) {
    const inputPath = path.join(dir, file)
    const meta      = await sharp(inputPath).metadata()
    const size      = toKB(fs.statSync(inputPath).size)
    const dims      = `${meta.width}x${meta.height}`
    const fmt       = meta.format || '?'
    const label     = path.relative(inputDir, inputPath)
    console.log(`  ${label.padEnd(30)} ${fmt.padEnd(8)} ${dims.padEnd(14)} ${size} KB`)
  }
  console.log()
}

function ask(rl, question) {
  return new Promise(resolve => rl.question(question, resolve))
}

async function promptPerImage(rl, entry, index, total) {
  const inputPath = path.join(entry.dir, entry.file)
  const sizeKB    = toKB(fs.statSync(inputPath).size)
  const ext       = path.extname(entry.file).toLowerCase().replace('.', '')
  const meta      = await sharp(inputPath).metadata()
  const label     = path.relative(inputDir, inputPath)

  console.log(`\n[${index}/${total}] ${label} (${sizeKB} KB)`)

  const skipAnswer = await ask(rl, `  Skip? [Y/N]: `)
  if (skipAnswer.trim().toLowerCase() === 'y') return null

  const qAnswer = await ask(rl, `  Quality [${quality}]: `)
  const fAnswer = await ask(rl, `  Format  [${ext}]: `)
  const wAnswer = await ask(rl, `  Width   [${meta.width}px]: `)

  return {
    quality : qAnswer.trim() ? Number(qAnswer) : quality,
    format  : fAnswer.trim() ? fAnswer.trim()  : null,
    width   : wAnswer.trim() ? Number(wAnswer) : null,
  }
}

function printSummary(success, failed, totalIn, totalOut) {
  const saved = totalIn > 0 ? (((totalIn - totalOut) / totalIn) * 100).toFixed(1) : 0
  console.log(`Done. ${success} compressed${failed ? `, ${failed} failed` : ''}.`)
  if (success > 0)
    console.log(clr('dim', `Total: ${toMB(totalIn)} MB → ${toMB(totalOut)} MB (${saved}% smaller)`))
}

function timestamp() {
  return clr('gray', `[${new Date().toLocaleTimeString()}]`)
}

async function runWatch() {
  fs.mkdirSync(outputDir, { recursive: true })

  console.log(`${clr('cyan', '▸')} ${clr('bold', 'Watching')} ${inputDir}`)
  console.log(clr('gray', `  Output → ${outputDir}`))
  console.log(clr('dim',  `  Press Ctrl+C to stop.\n`))

  const watcher = chokidar.watch(inputDir, {
    ignored          : [outputDir, /(^|[/\\])\../],
    persistent       : true,
    ignoreInitial    : true,
    awaitWriteFinish : { stabilityThreshold: 500, pollInterval: 100 }
  })

  watcher.on('add', async filePath => {
    const file = path.basename(filePath)
    if (!SUPPORTED.includes(path.extname(file).toLowerCase())) return

    const base       = path.basename(file, path.extname(file))
    const outExt     = format ? `.${format}` : path.extname(file).toLowerCase()
    const outputPath = path.join(outputDir, base + outExt)

    console.log(`${timestamp()} ${clr('green', file)} detected`)
    try {
      await compressFile(filePath, outputPath, { quality, format, width, keepMeta })
    } catch (err) {
      console.error(`${timestamp()} ${clr('red', 'FAILED')} ${file}: ${err.message}\n`)
    }
  })
}

async function runBatch(entries, opts) {
  const usedPaths = new Set()
  let success = 0, failed = 0, skipped = 0
  let totalIn = 0, totalOut = 0

  for (const { file, dir, subdir } of entries) {
    const inputPath  = path.join(dir, file)
    const base       = path.basename(file, path.extname(file))
    const outExt     = opts.format ? `.${opts.format}` : path.extname(file).toLowerCase()
    const outputPath = resolveOutputPath(base, outExt, subdir, usedPaths)

    if (!overwrite && fs.existsSync(outputPath)) {
      console.log(`  ${clr('gray', 'skipped')}  ${file}  (already exists)\n`)
      skipped++
      continue
    }

    try {
      const { inSize, outSize } = await compressFile(inputPath, outputPath, opts)
      totalIn  += inSize
      totalOut += outSize
      success++
    } catch (err) {
      console.error(`  FAILED ${file}: ${err.message}\n`)
      failed++
    }
  }

  printSummary(success, failed, totalIn, totalOut)
  if (skipped) console.log(clr('dim', `${skipped} skipped (use -O to overwrite)`))
}

async function main() {
  if (args.help) {
    printHelp()
    process.exit(0)
  }

  validateArgs()

  if (watchMode) {
    await runWatch()
    return
  }

  fs.mkdirSync(outputDir, { recursive: true })

  const entries = collectFiles(inputDir)

  if (entries.length === 0) {
    console.log(`No supported images found${recursive ? ' (including subfolders)' : ''}.`)
    console.log(`Supported: ${SUPPORTED.join(', ')}`)
    process.exit(0)
  }

  if (analyze) {
    await runAnalyze(entries)
    process.exit(0)
  }

  if (interactive) {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout })

    console.log(`Found ${entries.length} image(s). Interactive mode.\n`)

    const usedPaths = new Set()
    const queue     = []

    for (let i = 0; i < entries.length; i++) {
      const opts = await promptPerImage(rl, entries[i], i + 1, entries.length)
      if (!opts) continue
      const entry  = entries[i]
      const outExt = opts.format ? `.${opts.format}` : path.extname(entry.file).toLowerCase()
      const base   = path.basename(entry.file, path.extname(entry.file))
      const outputPath = resolveOutputPath(base, outExt, entry.subdir, usedPaths)
      queue.push({ entry, opts, outputPath })
    }

    rl.close()

    if (queue.length === 0) {
      console.log('\nNothing to compress.')
      process.exit(0)
    }

    console.log(`\nCompressing ${queue.length} image(s)...\n`)

    let success = 0, failed = 0, totalIn = 0, totalOut = 0

    for (const { entry, opts, outputPath } of queue) {
      const inputPath = path.join(entry.dir, entry.file)
      try {
        const { inSize, outSize } = await compressFile(inputPath, outputPath, { ...opts, keepMeta })
        totalIn  += inSize
        totalOut += outSize
        success++
      } catch (err) {
        console.error(`  FAILED ${entry.file}: ${err.message}\n`)
        failed++
      }
    }

    printSummary(success, failed, totalIn, totalOut)
  } else {
    console.log(`Found ${entries.length} image(s). Compressing...\n`)
    await runBatch(entries, { quality, format, width, keepMeta })
  }

  openFolder(outputDir)
}

function openFolder(dir) {
  try {
    const isWSL = process.platform === 'linux' && process.env.WSL_DISTRO_NAME
    if (isWSL) {
      const winPath = execSync(`wslpath -w "${dir}"`).toString().trim()
      execSync(`explorer.exe "${winPath}"`)
    } else if (process.platform === 'darwin') {
      execSync(`open "${dir}"`)
    } else if (process.platform === 'win32') {
      execSync(`explorer "${dir}"`)
    } else {
      execSync(`xdg-open "${dir}"`)
    }
  } catch {
    // opening the folder is best-effort
  }
}

function toKB(bytes) { return (bytes / 1024).toFixed(1) }
function toMB(bytes) { return (bytes / 1024 / 1024).toFixed(2) }

main()
