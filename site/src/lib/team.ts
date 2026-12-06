/** The team's own agents: pinned first in Featured; without an image of their own they show the universe.eth logo. */
export const TEAM_AGENTS = ['ethglobal.universe.eth', 'ensv2-agentid.universe.eth']
export const TEAM_LOGO = '/universe-logo.png'

export const teamImage = (name: string, image: string) => image || (TEAM_AGENTS.includes(name) ? TEAM_LOGO : '')
