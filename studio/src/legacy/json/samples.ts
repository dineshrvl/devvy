export const SAMPLE_ORDERS = JSON.stringify({
  store: 'Northwind',
  updated: '2025-03-14T09:30:00Z',
  orders: [
    { id: 1001, customer: { name: 'Ada Lovelace', email: 'ada@example.com', country: 'UK' }, status: 'shipped', total: 129.5, tags: ['priority', 'gift'], items: [{ sku: 'KB-01', qty: 1, price: 89.5 }, { sku: 'MS-02', qty: 2, price: 20 }], note: null },
    { id: 1002, customer: { name: 'Grace Hopper', email: 'grace@example.com', country: 'US' }, status: 'pending', total: 42, tags: [], items: [{ sku: 'CB-07', qty: 3, price: 14 }], note: 'Leave at the door' },
    { id: 1003, customer: { name: 'Alan Turing', email: 'alan@example.com', country: 'UK' }, status: 'shipped', total: 310, tags: ['priority'], items: [{ sku: 'MN-11', qty: 1, price: 310 }], note: '' },
    { id: 1004, customer: { name: 'Katherine Johnson', email: 'katherine@example.com', country: 'US' }, status: 'cancelled', total: 18.75, tags: ['gift'], items: [{ sku: 'ST-03', qty: 5, price: 3.75 }], note: null },
    { id: 1005, customer: { name: 'Linus Torvalds', email: 'linus@example.com', country: 'FI' }, status: 'shipped', total: 75.2, tags: [], items: [{ sku: 'KB-01', qty: 1, price: 75.2 }], note: 'Invoice needed' },
  ],
}, null, 2);

export const JSONPATH_EXAMPLES: { label: string; expr: string }[] = [
  { label: 'Every order', expr: '$.orders[*]' },
  { label: 'One field of every item', expr: '$.orders[*].customer.email' },
  { label: 'First item', expr: '$.orders[0]' },
  { label: 'Last item', expr: '$.orders[-1:]' },
  { label: 'Slice: first two', expr: '$.orders[0:2]' },
  { label: 'Every second item', expr: '$.orders[::2]' },
  { label: 'Filter by number', expr: '$.orders[?(@.total > 100)]' },
  { label: 'Filter by text', expr: "$.orders[?(@.status == 'shipped')].id" },
  { label: 'Filter with and / or', expr: "$.orders[?(@.total < 100 && @.customer.country == 'US')]" },
  { label: 'Filter on a nested array', expr: "$.orders[?(@.tags.includes('gift'))].id" },
  { label: 'Field exists and is not null', expr: '$.orders[?(@.note)]' },
  { label: 'Regular expression', expr: '$.orders[?(/^A/.test(@.customer.name))].customer.name' },
  { label: 'Recursive descent: every "sku"', expr: '$..sku' },
  { label: 'Union of fields', expr: "$.orders[*]['id','status']" },
  { label: 'All property names of an object', expr: '$.orders[0].customer.*~' },
  { label: 'Everything (every node)', expr: '$..*' },
];
