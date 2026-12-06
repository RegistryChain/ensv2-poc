/** The universe.eth mark (universe-eth-kit eth-logo-4); the same drawing is the favicon, `app/icon.svg`. */
export function Logo({ size = 32 }: { size?: number }) {
  return (
    <svg aria-hidden height={size} viewBox="0 0 512 512" width={size}>
      <defs>
        <linearGradient id="uni-logo" x1="0" x2="1" y1="0" y2="1">
          <stop offset="0" stopColor="#6FB1FF" />
          <stop offset="1" stopColor="#3466F6" />
        </linearGradient>
      </defs>
      <rect fill="url(#uni-logo)" height="512" rx="112" width="512" />
      <path d="M150 96 C150 96 120 200 160 280 C190 340 250 360 256 410 C200 400 120 360 106 270 C94 190 150 96 150 96Z" fill="#FFF8EC" />
      <path d="M362 96 C362 96 392 200 352 280 C322 340 262 360 256 410 C312 400 392 360 406 270 C418 190 362 96 362 96Z" fill="#FFF8EC" opacity=".82" />
      <circle cx="210" cy="222" fill="#FFF8EC" r="27" />
      <circle cx="302" cy="222" fill="#FFF8EC" r="27" />
    </svg>
  )
}
