import { useState } from 'react'

const IMG_BASE = 'https://img.nuzlocke.app'
const src = (url: string) => (url.startsWith('https://') ? url : `${IMG_BASE}${url}.webp`)

interface TrainerImageProps {
  /** A path on img.nuzlocke.app or a full URL; a list shows the trainers side by side */
  imageUrl?: string | string[]
  name: string
  size?: number
  className?: string
}

export function TrainerImage({ imageUrl, name, size = 80, className = '' }: TrainerImageProps) {
  const [failed, setFailed] = useState(false)

  if (!imageUrl || failed) {
    return (
      <div
        className={`rounded bg-elevated flex items-center justify-center text-text-muted text-xs font-medium ${className}`}
        style={{ width: size, height: size, minWidth: size }}
      >
        {name.slice(0, 2).toUpperCase()}
      </div>
    )
  }

  if (Array.isArray(imageUrl)) {
    // The middle of each picture, where the trainer stands
    return (
      <div role="img" aria-label={name} className={`flex ${className}`} style={{ width: size, height: size, minWidth: size }}>
        {imageUrl.map((url) => (
          <img key={url} src={src(url)} alt="" className="object-cover h-full" style={{ width: size / imageUrl.length }} onError={() => setFailed(true)} />
        ))}
      </div>
    )
  }

  return (
    <img
      src={src(imageUrl)}
      alt={name}
      width={size}
      height={size}
      className={`object-contain ${className}`}
      style={{ width: size, height: size, minWidth: size }}
      onError={() => setFailed(true)}
    />
  )
}
