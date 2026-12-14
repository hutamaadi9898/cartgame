// The simulation's "shattered" is a generic impact threshold. Describe the
// material here without altering saved reasons, scores, or rescue replays.
const impactText = new Map<string, string>([
  ['apples', 'spilled its fruit'], ['eggs', 'cracked'], ['milk', 'leaked'],
  ['toolbox', 'was dented'], ['crock', 'shattered'], ['flowers', 'spilled'],
  ['lantern', 'shattered'], ['rope', 'came loose'], ['chest', 'was damaged'],
  ['clock', 'cracked'], ['jars', 'broke'], ['linens', 'came loose'],
])

/** Append after the cargo name, before "at [road event]". */
export function damageLabel(id: string, reason: string): string {
  if (reason === 'slid off') return 'slid off'
  if (reason === 'tipped') return 'tipped over'
  if (reason === 'crushed') return id === 'jars' ? 'were crushed' : 'was crushed'
  return reason === 'shattered' ? impactText.get(id) ?? 'broke' : 'took damage'
}
