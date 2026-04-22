# compress-img

A local image compression tool. Run it in any folder, get compressed images out. No uploads, fully offline.

## Setup

```bash
npm install
```

## Usage

Run from any folder containing images:

```bash
compress
```

Compressed images are saved to a `./compressed` subfolder. Originals are never touched.

## Options

| Flag | Default | Description |
|------|---------|-------------|
| `-q, --quality` | `80` | Compression quality (1–100) |
| `-f, --format` | same as input | Output format |
| `-w, --width` | original | Resize to width in px (won't enlarge) |
| `-i, --input` | current dir | Input folder |
| `-o, --output` | `./compressed` | Output folder |
| `-m, --keep-meta` | off | Preserve EXIF metadata |
| `-r, --recursive` | off | Scan subfolders too |
| `-O, --overwrite` | off | Overwrite existing output files |
| `-I, --interactive` | off | Configure each image individually |
| `-a, --analyze` | off | Preview images without compressing |
| `-W, --watch` | off | Watch folder and compress on new images |
| `-h, --help` | | Show help |

## Examples

```bash
# Defaults — quality 80, same format, no resize
compress

# Lower quality
compress -q 65

# Convert everything to WebP
compress -f webp

# Resize to max 1920px wide
compress -w 1920

# Combine options
compress -q 75 -f webp -w 1920

# Scan subfolders
compress -r

# Configure each image individually
compress -I

# Preview what's in the folder before compressing
compress -a

# Watch for new images and compress automatically
compress -W

# Custom folders
compress -i ~/Photos -o ~/Photos/compressed
```

## Supported formats

JPEG, PNG, WebP, AVIF, TIFF

## Quality guide

| Quality | Use case |
|---------|----------|
| `90–100` | Print, archiving |
| `75–85` | Web, general use |
| `60–75` | Thumbnails, previews |
| `< 60` | Heavy compression, noticeable loss |

## Notes

- Metadata (EXIF) is stripped by default. Use `-m` to preserve it.
- JPEG uses the MozJPEG encoder for better compression at the same quality.
- WebP and AVIF use maximum effort encoding for smaller files.
- If two source images would produce the same output filename, the second is automatically renamed (`photo_1.jpg`, etc.).
- Already-compressed files are skipped by default. Use `-O` to overwrite.
