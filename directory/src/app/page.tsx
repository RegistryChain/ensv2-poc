import { EntitiesTable } from '@components/blocks/EntitiesTable/index'

// Agents first: this POC lists ERC-8004 agents of every chain (the URL can still pick any type).
export default function DirectoryPage() {
  return <EntitiesTable defaults={{ type: 'agent' }} />
}
