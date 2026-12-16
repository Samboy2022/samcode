export function memberPrice(p) {
  return Math.round(p * (1 - 0.1) * 100) / 100;
}
export function vipPrice(p) {
  return Math.round(p * (1 - 0.2) * 100) / 100;
}
