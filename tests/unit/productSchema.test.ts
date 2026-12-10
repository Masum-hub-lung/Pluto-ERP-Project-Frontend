import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Product } from '../../src/api/contract.gen'
import { emptyProduct, productSchema, toProductForm, toProductInput, trimZeros } from '../../src/lib/productSchema'

const values = (over: Record<string, unknown> = {}) => productSchema.parse({
  ...emptyProduct, name: ' Soybean oil 5L jar ', unit_id: '4', selling_price: '920.00', income_ledger_id: '31',
  warehouses: [{ warehouse_id: 1, name: 'Tejgaon', reorder_level: '20', reorder_qty: '' }, { warehouse_id: 2, name: 'Narayanganj', reorder_level: '', reorder_qty: '' }],
  ...over,
})

test('a product: decimal strings kept as text, empties become null, every warehouse row sent', () => {
  const input = toProductInput(values({ code: 'oil-9', wholesale_price: '900', last_purchase_cost: '845.5' }), 'add')
  assert.equal(input.name, 'Soybean oil 5L jar')
  assert.equal(input.code, 'OIL-9')
  assert.equal(input.selling_price, '920.00')
  assert.equal(input.wholesale_price, '900')
  assert.equal(input.last_purchase_cost, '845.5')
  assert.equal(input.barcode, null)
  assert.equal(input.category_id, null)
  assert.equal(input.expense_ledger_id, null)
  assert.deepEqual(input.warehouses, [{ warehouse_id: 1, reorder_level: '20', reorder_qty: '0' }, { warehouse_id: 2, reorder_level: '0', reorder_qty: '0' }])
})

test('a service sends no warehouse rows and no purchase cost (CF-09)', () => {
  const input = toProductInput(values({ item_type: 'service', last_purchase_cost: '10', expense_ledger_id: '40' }), 'add')
  assert.equal(input.warehouses, undefined)
  assert.equal(input.last_purchase_cost, null)
  assert.equal(input.expense_ledger_id, 40)
})

test('the selling price may wait: empty is sent as null (0.00 on the server) and 0.00 shows as empty', () => {
  assert.equal(productSchema.safeParse(values({ selling_price: '' })).success, true)
  assert.equal(toProductInput(values({ selling_price: ' ' }), 'add').selling_price, null)
  assert.equal(toProductInput(values({ selling_price: '' }), 'edit').selling_price, null)
  const form = toProductForm({ item_type: 'product', name: 'Lux soap', code: 'PRD-00001', unit: 'pcs', unit_id: 4, selling_price: '0.00', income_ledger_id: 31,
    track_stock: true, stock_status: 'out_of_stock', units: [], is_active: true, version: 1 } as never, '4', [])
  assert.equal(form.selling_price, '')
})

test('on edit the code (SKU) and an unchosen expense account are not sent', () => {
  const input = toProductInput(values({ code: '' }), 'edit')
  assert.equal(input.code, undefined)
  assert.equal('code' in toProductInput(values({ code: 'OIL-00001' }), 'edit'), false, 'the SKU never changes after save')
  assert.equal('expense_ledger_id' in input, false)
  assert.equal(toProductInput(values({ code: '' }), 'add').code, undefined)
})

test('shape checks: required fields and decimal places', () => {
  const r = productSchema.safeParse({ ...emptyProduct, selling_price: '9.999', warehouses: [{ warehouse_id: 1, name: 'T', reorder_level: '1.2345', reorder_qty: '' }] })
  assert.equal(r.success, false)
  const paths = r.success ? [] : r.error.issues.map((i) => i.path.join('.'))
  for (const p of ['name', 'unit_id', 'income_ledger_id', 'selling_price', 'warehouses.0.reorder_level']) assert.ok(paths.includes(p), `${p} in ${paths}`)
})

test('trimZeros shows API quantities without trailing zeros, and zero as empty', () => {
  assert.equal(trimZeros('20.000'), '20')
  assert.equal(trimZeros('12.500'), '12.5')
  assert.equal(trimZeros('0.000'), '')
  assert.equal(trimZeros(null), '')
  assert.equal(trimZeros('100'), '100')
})

test('extra units (BR-069): sent as unit id and factor text; a zero factor or a missing unit is refused', () => {
  const input = toProductInput(values({ units: [{ unit_id: '6', factor: ' 12 ' }, { unit_id: '7', factor: '144' }] }), 'edit')
  assert.deepEqual(input.units, [{ unit_id: 6, factor: '12' }, { unit_id: 7, factor: '144' }])
  assert.deepEqual(toProductInput(values(), 'edit').units, [], 'no rows: the item keeps only its base unit')
  for (const bad of [{ unit_id: '6', factor: '0' }, { unit_id: '6', factor: '0.000' }, { unit_id: '6', factor: '-2' }, { unit_id: '6', factor: '1.1234567' }, { unit_id: '', factor: '12' }]) {
    assert.equal(productSchema.safeParse({ ...values(), units: [bad] }).success, false, JSON.stringify(bad))
  }
})

test('toProductForm reads the base unit id and the extra units without the base row', () => {
  const form = toProductForm({ item_type: 'product', name: 'Lux soap', code: 'PRD-0001', unit: 'pcs', unit_id: 4, selling_price: '55.00', income_ledger_id: 31,
    is_active: true, units: [{ unit_id: 4, name: 'pcs', factor: '1.000000', is_base: true }, { unit_id: 6, name: 'box', factor: '12.000000', is_base: false }] } as unknown as Product, '', [])
  assert.equal(form.unit_id, '4')
  assert.deepEqual(form.units, [{ unit_id: '6', factor: '12' }])
})
