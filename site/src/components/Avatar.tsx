'use client'

import { useState } from 'react'

const initials = (name: string) =>
  name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('') || '?'

/** A stable hue per name, so agents without an image still look distinct. */
const hue = (name: string) => [...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7)

/** The agent's image, or its initials on a colour from its name when there is none or it fails to load. */
export function Avatar({ name, image, size = 56 }: { name: string; image: string; size?: number }) {
  const [broken, setBroken] = useState(false)
  const h = hue(name)
  return (
    <div
      className="avatar"
      style={{ width: size, height: size, background: `linear-gradient(135deg, hsl(${h} 80% 62%), hsl(${(h + 50) % 360} 75% 45%))` }}
    >
      {image && !broken ? (
        // eslint-disable-next-line @next/next/no-img-element -- agent images come from any host
        <img
          alt=""
          loading="lazy"
          onError={() => setBroken(true)}
          // An image that failed before hydration fires no onError; catch it here.
          ref={(el) => {
            if (el?.complete && !el.naturalWidth) setBroken(true)
          }}
          src={image}
        />
      ) : (
        <span>{initials(name)}</span>
      )}
    </div>
  )
}
