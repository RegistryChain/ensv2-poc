import type { DirectoryDefaults } from '@utilities/directory/query'

export type EntitiesTableProps = {
  heading?: string
  description?: string
  /** The page's default filters (the URL overrides them). */
  defaults?: DirectoryDefaults
}
