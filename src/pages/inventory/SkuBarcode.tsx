import { useEffect, useState } from 'react'
import type { Product } from '../../api/contract.gen'
import { fetchProductLabels, useCodePreview, type LabelLayout } from '../../api/inventory'
import { openPdf } from '../../api/trade'
import { useToast } from '../../app/toast'
import { ds } from '../../ds'
import { ProblemBanner } from '../../components/ProblemBanner'
import { ResponsiveDialog } from '../../components/ResponsiveDialog'

/**
 * SKU and barcodes (D2 preview, D4 Print barcode labels). The item code is its SKU and the value of its Code 128
 * barcode. The API numbers the code, checks it and draws the barcode (GET /products/code-preview); the app only shows
 * them. Labels are a PDF from GET /products/{id}/labels/pdf.
 */

/** Same pattern as the form's code check (lib/productSchema.ts); other text is not sent for a preview. */
export const CODE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9-]*$/

function useDebounced<T>(value: T, ms = 300): T {
  const [v, setV] = useState(value)
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms)
    return () => clearTimeout(t)
  }, [value, ms])
  return v
}

const box = { background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 'var(--radius-md)', padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: 8 } as const

/**
 * The barcode picture of a code; the API's SVG data URI in an <img>, so nothing from it runs on the page. Always black
 * bars on white with a margin (the quiet zone), in the dark theme too, like the paper previews: otherwise it cannot scan.
 */
export function BarcodeImage({ image, code, height = 56 }: { image: string; code: string; height?: number }) {
  return (
    <span style={{ display: 'block', maxWidth: 300, padding: '6px 10px', background: '#fff', borderRadius: 'var(--radius-sm)', border: '1px solid var(--line)' }}>
      <img src={image} alt={`Barcode ${code}`} style={{ display: 'block', width: '100%', height }} data-testid="sku-barcode" />
    </span>
  )
}

/**
 * The form's aside card. Add: the code typed (checked: free or taken) or, empty, the category series' next number (given
 * when the item is saved). Edit: the saved code, fixed.
 */
export function SkuPreview({ mode, categoryId, typed, saved }: { mode: 'add' | 'edit'; categoryId: string; typed: string; saved?: string }) {
  const { Skeleton } = ds()
  const code = useDebounced(typed.trim())
  const valid = code === '' || (CODE_PATTERN.test(code) && code.length <= 30)
  const query = mode === 'edit' ? { code: saved } : code ? { code } : categoryId ? { category_id: Number(categoryId) } : {}
  const q = useCodePreview(query, mode === 'add' ? valid : !!saved)
  const p = q.data

  let note: React.ReactNode = null
  if (mode === 'edit') note = 'Fixed once saved: it is on the item\'s barcode labels.'
  else if (!valid) note = 'Use letters, digits and dashes to see the barcode.'
  else if (p?.auto) note = 'Next number in the category\'s series, given when you save. Type a code to use your own.'
  else if (p && !p.available) note = <span style={{ color: 'var(--negative)' }} role="alert">Another item already uses this code.</span>
  else if (p) note = 'This code is free.'

  return (
    <section style={box} data-testid="sku-preview" aria-live="polite">
      <span className="lf-label">SKU and barcode</span>
      {q.isError ? <span style={{ fontSize: 13, color: 'var(--ink-muted)' }}>Could not show the barcode now.</span>
        : !p || !valid ? (valid ? <><Skeleton width="60%" height={20} /><Skeleton height={56} /></> : null)
          : <>
            <span className="lf-mono" style={{ font: '500 18px/24px var(--font-mono)' }} data-testid="sku-code">{p.code}</span>
            <BarcodeImage image={p.barcode.image} code={p.code} />
          </>}
      {note && <span style={{ fontSize: 13, lineHeight: '18px', color: 'var(--ink-muted)' }}>{note}</span>}
    </section>
  )
}

/** D4 "Print barcode labels": how many, which paper, with or without the price; opens the PDF to print. */
export function PrintLabelsDialog({ product, onClose }: { product: Product; onClose: () => void }) {
  const { Button, Field, Input, Segmented, Switch } = ds()
  const toast = useToast()
  const [copies, setCopies] = useState('1')
  const [layout, setLayout] = useState<LabelLayout>('roll')
  const [showPrice, setShowPrice] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const n = /^\d{1,3}$/.test(copies.trim()) ? Number(copies.trim()) : 0
  const badCopies = n < 1 || n > 200

  async function print() {
    if (badCopies) return
    setBusy(true)
    setError(null)
    try {
      await openPdf(() => fetchProductLabels(product.id, { copies: n, layout, show_price: showPrice }), `labels-${product.code}.pdf`)
      toast({ tone: 'positive', title: `${n} label${n === 1 ? '' : 's'} ready to print`, description: 'Print the PDF at 100% (actual size).' })
      onClose()
    } catch (e) {
      setError(e)
    } finally {
      setBusy(false)
    }
  }

  return (
    <ResponsiveDialog title="Print barcode labels" description={`${product.name} · ${product.code}`} onClose={onClose} testId="labels-dialog"
      footer={<>
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button variant="primary" icon="printer" loading={busy} disabled={busy || badCopies} onClick={() => void print()} data-testid="print-labels">Print labels</Button>
      </>}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <ProblemBanner error={error} />
        <Field label="Number of labels" error={copies.trim() !== '' && badCopies ? 'Enter 1 to 200' : undefined} htmlFor="labels-copies">
          <Input id="labels-copies" inputMode="numeric" value={copies} onChange={(e) => setCopies(e.target.value)} invalid={copies.trim() !== '' && badCopies} />
        </Field>
        <Field label="Paper">
          <Segmented value={layout} onChange={(v) => setLayout(v as LabelLayout)}
            options={[{ value: 'roll', label: 'Label printer (50 × 25 mm)' }, { value: 'a4', label: 'A4 sheet (3 × 8)' }]} />
        </Field>
        <Switch label="Print the selling price" checked={showPrice} onChange={setShowPrice} />
      </div>
    </ResponsiveDialog>
  )
}
