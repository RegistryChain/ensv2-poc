import React from 'react'

import classes from './index.module.scss'

export const DIRECTORY_UNAVAILABLE_MESSAGE =
  'Search is temporarily unavailable. Please try again.'

export type DirectoryUnavailableProps = {
  message?: string
  onRetry: () => void
}

export const DirectoryUnavailable: React.FC<DirectoryUnavailableProps> = ({
  message = DIRECTORY_UNAVAILABLE_MESSAGE,
  onRetry,
}) => (
  <div className={classes.errorState}>
    <p>{message}</p>
    <button className={classes.paginationButton} onClick={onRetry} type="button">
      Retry
    </button>
  </div>
)
