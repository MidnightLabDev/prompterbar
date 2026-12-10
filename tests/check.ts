// A tiny test helper: check(name, condition) and a summary count.
export function suite() {
  let failed = 0
  const check = (name: string, ok: boolean, detail?: unknown) => {
    if (ok) console.log(`  ok  ${name}`)
    else {
      failed++
      console.log(`  FAIL ${name}${detail !== undefined ? `: ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`)
    }
  }
  return { check, failed: () => failed }
}
