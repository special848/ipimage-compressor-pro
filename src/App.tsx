
import { useRef, useState } from 'react'
import './App.css'

type ImageInfo = {
  file: File
  url: string
  width: number
  height: number
}

type OutputFormat = 'image/jpeg' | 'image/png' | 'image/webp'

const presets = [
  20, 50, 100, 150, 200, 250, 300, 500,
  750, 1024, 2048, 5120,
]

const formatSize = (bytes: number) => {
  if (bytes < 1024) return `${bytes} bytes`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

function App() {
  const fileInputRef = useRef<HTMLInputElement>(null)

  const [image, setImage] = useState<ImageInfo | null>(null)
  const [targetSize, setTargetSize] = useState(200)
  const [customSize, setCustomSize] = useState('')
  const [customUnit, setCustomUnit] = useState<'KB' | 'MB'>('KB')
  const [quality, setQuality] = useState(80)
  const [format, setFormat] = useState<OutputFormat>('image/jpeg')
  const [result, setResult] = useState<Blob | null>(null)
  const [resultDimensions, setResultDimensions] = useState<{
    width: number
    height: number
  } | null>(null)
  const [resultUrl, setResultUrl] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')

  const targetBytes = () => {
    const custom = Number(customSize)

    if (customSize.trim() !== '' && custom > 0) {
      return custom * (customUnit === 'MB' ? 1024 * 1024 : 1024)
    }

    return targetSize * 1024
  }

  const loadImage = (file?: File) => {
    if (!file) return

    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setMessage('Please select a JPG, PNG, or WebP image.')
      return
    }

    const url = URL.createObjectURL(file)
    const img = new Image()

    img.onload = () => {
      if (image?.url) URL.revokeObjectURL(image.url)
      if (resultUrl) URL.revokeObjectURL(resultUrl)

      setImage({
        file,
        url,
        width: img.naturalWidth,
        height: img.naturalHeight,
      })

      setResult(null)
      setResultDimensions(null)
      setResultUrl('')
      setMessage('')
    }

    img.onerror = () => {
      URL.revokeObjectURL(url)
      setMessage('The selected image could not be opened.')
    }

    img.src = url
  }

  const createBlob = (
    canvas: HTMLCanvasElement,
    mimeType: OutputFormat,
    imageQuality: number,
  ): Promise<Blob | null> => {
    return new Promise((resolve) => {
      canvas.toBlob(resolve, mimeType, imageQuality)
    })
  }

  const compressImage = async () => {
    if (!image) {
      setMessage('Please upload an image first.')
      return
    }

    const target = targetBytes()

    if (!Number.isFinite(target) || target <= 0) {
      setMessage('Please enter a valid target file size.')
      return
    }

    // Do not re-encode an image that already meets the target.
    if (image.file.size <= target) {
      if (resultUrl) URL.revokeObjectURL(resultUrl)

      setResult(null)
      setResultDimensions(null)
      setResultUrl('')
      setMessage(
        `Your original image is already ${formatSize(image.file.size)} and meets your ${formatSize(target)} target. No compression is necessary.`,
      )
      return
    }

    setBusy(true)
    setMessage('Compressing your image...')
    setResult(null)
    setResultDimensions(null)

    if (resultUrl) URL.revokeObjectURL(resultUrl)
    setResultUrl('')

    try {
      const original = new Image()

      await new Promise<void>((resolve, reject) => {
        original.onload = () => resolve()
        original.onerror = () => reject(new Error('Unable to load image.'))
        original.src = image.url
      })

      const canvas = document.createElement('canvas')
      const context = canvas.getContext('2d')

      if (!context) {
        throw new Error('Your browser could not create an image canvas.')
      }

      let bestBlob: Blob | null = null
      let bestDimensions: { width: number; height: number } | null = null
      let achievedTarget = false

      let width = original.naturalWidth
      let height = original.naturalHeight

      const maxDimensionAttempts = 14

      for (
        let dimensionAttempt = 0;
        dimensionAttempt < maxDimensionAttempts;
        dimensionAttempt++
      ) {
        canvas.width = Math.max(1, Math.round(width))
        canvas.height = Math.max(1, Math.round(height))

        context.clearRect(0, 0, canvas.width, canvas.height)

        if (format === 'image/jpeg') {
          context.fillStyle = '#ffffff'
          context.fillRect(0, 0, canvas.width, canvas.height)
        }

        context.drawImage(original, 0, 0, canvas.width, canvas.height)

        if (format === 'image/png') {
          const blob = await createBlob(canvas, format, 1)

          if (!blob || blob.type !== format) {
            throw new Error(
              'Your browser could not create the selected image format.',
            )
          }

          if (!bestBlob || blob.size < bestBlob.size) {
            bestBlob = blob
            bestDimensions = {
              width: canvas.width,
              height: canvas.height,
            }
          }

          if (blob.size <= target) {
            bestBlob = blob
            bestDimensions = {
              width: canvas.width,
              height: canvas.height,
            }
            achievedTarget = true
            break
          }
        } else {
          let low = 0.05
          let high = quality / 100
          let qualifyingBlob: Blob | null = null

          for (let attempt = 0; attempt < 12; attempt++) {
            const currentQuality = (low + high) / 2
            const blob = await createBlob(canvas, format, currentQuality)

            if (!blob || blob.type !== format) {
              throw new Error(
                'Your browser could not create the selected image format.',
              )
            }

            if (blob.size <= target) {
              qualifyingBlob = blob
              low = currentQuality
            } else {
              high = currentQuality
            }
          }

          if (qualifyingBlob) {
            bestBlob = qualifyingBlob
            bestDimensions = {
              width: canvas.width,
              height: canvas.height,
            }
            achievedTarget = true
            break
          }

          const lowestQualityBlob = await createBlob(canvas, format, 0.05)

          if (!lowestQualityBlob || lowestQualityBlob.type !== format) {
            throw new Error(
              'Your browser could not create the selected image format.',
            )
          }

          if (!bestBlob || lowestQualityBlob.size < bestBlob.size) {
            bestBlob = lowestQualityBlob
            bestDimensions = {
              width: canvas.width,
              height: canvas.height,
            }
          }
        }

        width *= 0.85
        height *= 0.85
      }

      if (!bestBlob || !bestDimensions) {
        throw new Error('Compression failed. Please try another image.')
      }

      // Never replace the original with a larger file.
      if (bestBlob.size >= image.file.size) {
        setResult(null)
        setResultDimensions(null)
        setResultUrl('')
        setMessage(
          `Compression would not reduce your file size. The original is ${formatSize(image.file.size)}. Try another output format or keep the original.`,
        )
        return
      }

      const newUrl = URL.createObjectURL(bestBlob)

      setResult(bestBlob)
      setResultDimensions(bestDimensions)
      setResultUrl(newUrl)

      if (achievedTarget && bestBlob.size <= target) {
        setMessage(
          `Success! Your image is now ${formatSize(bestBlob.size)} and meets your target.`,
        )
      } else {
        setMessage(
          `Your image was reduced to ${formatSize(bestBlob.size)}, but the requested ${formatSize(target)} target could not be reached.`,
        )
      }
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : 'Something went wrong while compressing the image.',
      )
    } finally {
      setBusy(false)
    }
  }

  const downloadImage = () => {
    if (!result || !resultUrl) return

    const extension =
      format === 'image/jpeg'
        ? 'jpg'
        : format === 'image/png'
          ? 'png'
          : 'webp'

    const link = document.createElement('a')
    link.href = resultUrl
    link.download = `compressed-image.${extension}`
    document.body.appendChild(link)
    link.click()
    link.remove()
  }

  const resetImage = () => {
    if (image?.url) URL.revokeObjectURL(image.url)
    if (resultUrl) URL.revokeObjectURL(resultUrl)

    setImage(null)
    setResult(null)
    setResultDimensions(null)
    setResultUrl('')
    setMessage('')

    if (fileInputRef.current) {
      fileInputRef.current.value = ''
    }
  }

  const compressionPercentage =
    image && result
      ? Math.max(
          0,
          Math.round((1 - result.size / image.file.size) * 100),
        )
      : 0

  return (
    <main className="app">
      <header className="header">
        <a className="brand" href="/">
          <span className="brand-icon">IP</span>
          <span>Image Compressor <strong>Pro</strong></span>
        </a>
        <span className="free-label">100% Free</span>
      </header>

      <section className="hero-section">
        <span className="eyebrow">SIMPLE. FAST. PRIVATE.</span>
        <h1>Compress images without losing control.</h1>
        <p>
          Reduce your image file size to your preferred target.
          Free to use, with no account and no image uploads to a server.
        </p>
      </section>

      <section className="workspace">
        <div className="upload-card">
          <div className="section-heading">
            <div>
              <span className="step-label">STEP 01</span>
              <h2>Upload your image</h2>
            </div>
          </div>

          <button
            type="button"
            className="upload-area"
            onClick={() => fileInputRef.current?.click()}
          >
            <span className="upload-icon">↑</span>
            <strong>Choose an image</strong>
            <span>Click to browse your device</span>
            <small>JPG, PNG and WebP supported</small>
          </button>

          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            hidden
            onChange={(event) => loadImage(event.target.files?.[0])}
          />

          {image && (
            <div className="file-details">
              <div className="file-icon">IMG</div>
              <div className="file-info">
                <strong>{image.file.name}</strong>
                <span>
                  {image.width} × {image.height} px · {formatSize(image.file.size)}
                </span>
              </div>
              <button
                type="button"
                className="text-button"
                onClick={resetImage}
              >
                Remove
              </button>
            </div>
          )}
        </div>

        <div className="settings-card">
          <div className="section-heading">
            <div>
              <span className="step-label">STEP 02</span>
              <h2>Choose your target size</h2>
            </div>
          </div>

          <p className="field-description">
            Select the maximum file size you want.
          </p>

          <div className="preset-grid">
            {presets.map((size) => (
              <button
                type="button"
                key={size}
                className={`preset-button ${
                  targetSize === size && !customSize ? 'selected' : ''
                }`}
                onClick={() => {
                  setTargetSize(size)
                  setCustomSize('')
                }}
              >
                {size >= 1024 ? `${size / 1024} MB` : `${size} KB`}
              </button>
            ))}
          </div>

          <div className="custom-size">
            <label htmlFor="custom-size">Or enter a custom target size</label>
            <div className="custom-input-row">
              <input
                id="custom-size"
                type="number"
                min="1"
                placeholder="Enter size"
                value={customSize}
                onChange={(event) => setCustomSize(event.target.value)}
              />
              <select
                value={customUnit}
                onChange={(event) =>
                  setCustomUnit(event.target.value as 'KB' | 'MB')
                }
                aria-label="Custom size unit"
              >
                <option value="KB">KB</option>
                <option value="MB">MB</option>
              </select>
            </div>
          </div>
        </div>

        <div className="settings-card">
          <div className="section-heading">
            <div>
              <span className="step-label">STEP 03</span>
              <h2>Compression settings</h2>
            </div>
          </div>

          <div className="quality-heading">
            <label htmlFor="quality">Image quality</label>
            <strong>{quality}%</strong>
          </div>

          <input
            id="quality"
            className="quality-slider"
            type="range"
            min="10"
            max="100"
            value={quality}
            onChange={(event) => setQuality(Number(event.target.value))}
          />

          <div className="range-labels">
            <span>Smaller file</span>
            <span>Higher quality</span>
          </div>

          <div className="format-field">
            <label htmlFor="format">Output format</label>
            <select
              id="format"
              value={format}
              onChange={(event) =>
                setFormat(event.target.value as OutputFormat)
              }
            >
              <option value="image/jpeg">JPG</option>
              <option value="image/png">PNG</option>
              <option value="image/webp">WebP</option>
            </select>
          </div>

          <button
            type="button"
            className="compress-button"
            onClick={compressImage}
            disabled={!image || busy}
          >
            {busy ? 'Compressing...' : 'Compress Image'}
            {!busy && <span>→</span>}
          </button>

          {message && (
            <p className="status-message" role="status">
              {message}
            </p>
          )}
        </div>
      </section>

      {image && (
        <section className="preview-section">
          <div className="preview-heading">
            <div>
              <span className="step-label">STEP 04</span>
              <h2>Image preview</h2>
            </div>
            {result && (
              <span className="savings-label">
                {compressionPercentage}% size reduction
              </span>
            )}
          </div>

          <div className="preview-grid">
            <div className="preview-card">
              <h3>Original image</h3>
              <div className="image-preview">
                <img src={image.url} alt="Original upload" />
              </div>
              <p>
                {formatSize(image.file.size)} · {image.width} × {image.height} px
              </p>
            </div>

            <div className="preview-card">
              <h3>Compressed image</h3>
              <div className="image-preview">
                {resultUrl ? (
                  <img src={resultUrl} alt="Compressed result" />
                ) : (
                  <div className="preview-placeholder">
                    Your compressed image will appear here
                  </div>
                )}
              </div>
              <p>
                {result && resultDimensions
                  ? `${formatSize(result.size)} · ${resultDimensions.width} × ${resultDimensions.height} px`
                  : 'Not compressed yet'}
              </p>
            </div>
          </div>

          {result && (
            <button
              type="button"
              className="download-button"
              onClick={downloadImage}
            >
              Download compressed image ↓
            </button>
          )}
        </section>
      )}

      <footer className="footer">
        <p>Image Compressor Pro</p>
        <span>
          Your images are processed locally in your browser. They are not
          uploaded to our servers.
        </span>
        <small>Free image compression for everyone.</small>
      </footer>
    </main>
  )
}

export default App
