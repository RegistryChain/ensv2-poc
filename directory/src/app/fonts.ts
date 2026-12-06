import localFont from 'next/font/local'

// Pinned locally like demo-ui (both fonts are SIL OFL, licences next to the files).
export const inter = localFont({
  src: '../fonts/inter/InterVariable.woff2',
  display: 'swap',
  variable: '--font-inter',
  weight: '100 900',
  style: 'normal',
})

// Names and IDs in the directory table, via the --font-mono variable set on its root.
export const robotoMono = localFont({
  src: '../fonts/roboto-mono/RobotoMonoVariable-latin.woff2',
  display: 'swap',
  preload: false,
  variable: '--font-mono',
  weight: '100 700',
  style: 'normal',
})
