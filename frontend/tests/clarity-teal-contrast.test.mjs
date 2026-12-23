import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const css = readFileSync(new URL('../app/globals.css', import.meta.url), 'utf8')
const blocks = [...css.matchAll(/(:root(?:\[data-role="freelancer"\])?|\.dark(?:\[data-role="freelancer"\])?) \{([\s\S]*?)\n\}/g)]
const palette = (selector) => Object.assign({}, ...blocks.filter((m) => m[1] === selector).map((m) =>
  Object.fromEntries([...m[2].matchAll(/--([\w-]+):\s*(#[\da-f]{6});/gi)].map((v) => [v[1], v[2]]))))
const light = palette(':root')
const dark = { ...light, ...palette('.dark') }
const freelancerLight = { ...light, ...palette(':root[data-role="freelancer"]') }
const freelancerDark = { ...dark, ...palette('.dark[data-role="freelancer"]') }
function luminance(hex) {
  const channels = hex.slice(1).match(/../g).map((part) => parseInt(part, 16) / 255)
    .map((v) => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
  return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722
}
function contrast(a, b) {
  const values = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (values[0] + 0.05) / (values[1] + 0.05)
}
for (const [name, colors] of Object.entries({ light, dark, freelancerLight, freelancerDark })) {
  test(`${name} text and labeled status palettes meet 4.5:1`, () => {
    for (const [text, surface] of [
      ['foreground', 'background'], ['card-foreground', 'card'],
      ['muted-foreground', 'muted'], ['primary', 'card'],
      ['primary-foreground', 'primary'], ['primary-foreground', 'primary-hover'],
      ['secondary-foreground', 'secondary'], ['accent-foreground', 'accent'],
      ['success', 'success-soft'], ['warning-foreground', 'warning-soft'],
      ['destructive', 'destructive-soft'], ['info', 'info-soft'], ['neutral', 'neutral-soft'],
      ['sidebar-foreground', 'sidebar'], ['sidebar-primary-foreground', 'sidebar-primary'],
    ]) {
      const ratio = contrast(colors[text], colors[surface])
      assert.ok(ratio >= 4.5, `${text} on ${surface}: ${ratio.toFixed(2)}:1`)
    }
  })
  test(`${name} input borders and focus colors meet 3:1`, () => {
    for (const [indicator, surface] of [
      ['input', 'background'], ['input', 'card'], ['ring', 'background'],
      ['ring', 'card'], ['sidebar-ring', 'sidebar'],
    ]) {
      const ratio = contrast(colors[indicator], colors[surface])
      assert.ok(ratio >= 3, `${indicator} on ${surface}: ${ratio.toFixed(2)}:1`)
    }
  })
}
