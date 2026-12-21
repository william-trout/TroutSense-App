export const TANK_COLORS=Object.freeze({blue:'#3182ce',gray:'#84939c',brown:'#9b7041',green:'#23865d',purple:'#8056b3',black:'#343a40'});
export function defaultTankColor(name=''){return /black/i.test(name)?'black':/gray|grey/i.test(name)?'gray':'blue';}
export function tankColorKey(t){return Object.hasOwn(TANK_COLORS,t?.color)?t.color:defaultTankColor(t?.name);}
export function tankColor(t){return TANK_COLORS[tankColorKey(t)];}
