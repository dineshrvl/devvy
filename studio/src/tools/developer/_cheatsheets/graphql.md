---
lang: graphql
docs: GraphQL learn | https://graphql.org/learn/
docs: GraphQL specification | https://spec.graphql.org/
---
Queries, mutations and the schema language. Send them from the API Client's GraphQL mode, which reads the schema for autocomplete.

## Queries

### Basic query with nested fields
```
query {
  user(id: "42") {
    id
    name
    orders(first: 5) {
      id
      total
    }
  }
}
```

### Variables
Send variables as JSON next to the query: {"id": "42", "first": 10}.
```
query GetUser($id: ID!, $first: Int = 5) {
  user(id: $id) {
    name
    orders(first: $first) { id total }
  }
}
```

### Aliases
```
query {
  ada: user(id: "1") { name }
  lin: user(id: "2") { name }
}
```

### Fragments
```
fragment UserCard on User {
  id
  name
  avatarUrl(size: 64)
}

query {
  me { ...UserCard }
  team { members { ...UserCard } }
}
```

### Directives: include and skip
```
query Profile($withOrders: Boolean!) {
  me {
    name
    orders @include(if: $withOrders) { id }
  }
}
```

### Unions and interfaces (inline fragments)
```
query {
  search(text: "mug") {
    __typename
    ... on Product { name price }
    ... on Article { title url }
  }
}
```

### Cursor pagination (connections)
```
query Orders($after: String) {
  orders(first: 20, after: $after) {
    edges { cursor node { id total } }
    pageInfo { hasNextPage endCursor }
  }
}
```

## Mutations and subscriptions

### Mutation with an input type
```
mutation CreateOrder($input: CreateOrderInput!) {
  createOrder(input: $input) {
    order { id status }
    errors { field message }
  }
}
```

### Subscription
```
subscription OnOrderUpdated($id: ID!) {
  orderUpdated(id: $id) { id status updatedAt }
}
```

## Schema (SDL)

### Types, scalars and lists
! means non-null; [Order!]! is a non-null list of non-null orders.
```
scalar DateTime

type User {
  id: ID!
  name: String!
  email: String
  createdAt: DateTime!
  orders(first: Int = 10, after: String): OrderConnection!
}

type Order {
  id: ID!
  total: Float!
  status: OrderStatus!
  items: [OrderItem!]!
}

enum OrderStatus { PENDING PAID REFUNDED }
```

### Query, Mutation and input types
```
type Query {
  user(id: ID!): User
  search(text: String!): [SearchResult!]!
}

input CreateOrderInput {
  items: [OrderItemInput!]!
  note: String
}

type Mutation {
  createOrder(input: CreateOrderInput!): CreateOrderPayload!
}

union SearchResult = Product | Article
interface Node { id: ID! }
type Product implements Node { id: ID! name: String! price: Float! }
```

### Deprecation and descriptions
```
type User {
  "The user's display name"
  name: String!
  username: String @deprecated(reason: "Use name")
}
```

## Over HTTP

### Request body
```json
POST /graphql
Content-Type: application/json

{
  "query": "query GetUser($id: ID!) { user(id: $id) { name } }",
  "variables": { "id": "42" },
  "operationName": "GetUser"
}
```

### Response with partial errors
GraphQL usually answers 200 even when a field fails: check errors.
```json
{
  "data": { "user": null },
  "errors": [
    { "message": "Not authorised", "path": ["user"], "extensions": { "code": "FORBIDDEN" } }
  ]
}
```

### Introspection
```
query {
  __schema { queryType { name } types { name kind } }
  __type(name: "User") { fields { name type { name kind ofType { name } } } }
}
```

### curl
```shell
curl -s https://api.example.com/graphql \
  -H 'Content-Type: application/json' \
  -H "Authorization: Bearer $TOKEN" \
  -d '{"query":"{ me { name } }"}'
```

### GET requests and persisted queries
GET suits cacheable queries (never mutations); persisted queries send a hash instead of the text.
```
GET /graphql?query={me{name}}&operationName=Me
GET /graphql?extensions={"persistedQuery":{"version":1,"sha256Hash":"ecf4edb46db40b5132295c0291d62fb65d6759a9eedfa4d5d612dd5ec54a6b38"}}&variables={"id":"42"}
```

## Schema design

### Mutation payloads with typed errors
Expected failures (validation, not found) as part of the schema; errors[] for unexpected ones.
```
type Mutation {
  createOrder(input: CreateOrderInput!): CreateOrderResult!
}

union CreateOrderResult = CreateOrderSuccess | ValidationError | OutOfStock

type CreateOrderSuccess { order: Order! }
type ValidationError { field: String!, message: String! }
type OutOfStock { sku: String!, available: Int! }

mutation Place($input: CreateOrderInput!) {
  createOrder(input: $input) {
    __typename
    ... on CreateOrderSuccess { order { id total } }
    ... on ValidationError { field message }
    ... on OutOfStock { sku available }
  }
}
```

### Custom scalars, enums and defaults
```
scalar DateTime      # serialised as an ISO 8601 string
scalar Decimal       # money as a string, not Float
scalar JSON

enum SortOrder { ASC DESC }

input OrderFilter {
  status: [OrderStatus!]
  createdAfter: DateTime
  minTotal: Decimal
}

type Query {
  orders(filter: OrderFilter, first: Int = 20, after: String, sort: SortOrder = DESC): OrderConnection!
}
```

### Connection types for pagination
```
type OrderConnection {
  edges: [OrderEdge!]!
  pageInfo: PageInfo!
  totalCount: Int
}
type OrderEdge { cursor: String!, node: Order! }
type PageInfo { hasNextPage: Boolean!, hasPreviousPage: Boolean!, startCursor: String, endCursor: String }
```

### Custom directives
```
directive @auth(requires: Role = USER) on OBJECT | FIELD_DEFINITION
directive @cacheControl(maxAge: Int) on FIELD_DEFINITION | OBJECT
enum Role { USER ADMIN }

type Query {
  me: User @auth
  auditLog: [AuditEntry!]! @auth(requires: ADMIN) @cacheControl(maxAge: 0)
}
```

### Interfaces that implement interfaces and @oneOf inputs
```
interface Node { id: ID! }
interface Resource implements Node { id: ID!, url: String! }
type Image implements Resource & Node { id: ID!, url: String!, width: Int! }

input UserBy @oneOf {          # exactly one field must be given
  id: ID
  email: String
}
type Query { user(by: UserBy!): User }
```

## Servers

### N+1 queries and DataLoader
Resolving order.customer per order runs one query per row; batch the keys instead.
```javascript
import DataLoader from 'dataloader';
// one loader per request, so caching never leaks between users
const customerLoader = new DataLoader(async (ids) => {
  const rows = await db.query('SELECT * FROM customers WHERE id = ANY($1)', [ids]);
  const byId = new Map(rows.map((r) => [r.id, r]));
  return ids.map((id) => byId.get(id) ?? null);      // same order as the keys
});
const resolvers = { Order: { customer: (order, _args, ctx) => ctx.loaders.customer.load(order.customerId) } };
```

### Spring for GraphQL controller
```java
@Controller
class OrderGraphQl {
    @QueryMapping
    Order order(@Argument String id) { return orders.find(id); }

    @MutationMapping
    Order createOrder(@Argument CreateOrderInput input) { return orders.create(input); }

    @BatchMapping                                   // batches like DataLoader: one call per list of orders
    Map<Order, Customer> customer(List<Order> orders) { return customers.byOrders(orders); }

    @SchemaMapping(typeName = "Order", field = "total")
    BigDecimal total(Order order) { return order.lines().stream().map(Line::amount).reduce(BigDecimal.ZERO, BigDecimal::add); }
}
// schema files: src/main/resources/graphql/*.graphqls; GraphiQL: spring.graphql.graphiql.enabled=true
```

### Apollo Server resolvers
```javascript
const typeDefs = `#graphql
  type Query { user(id: ID!): User }
  type User { id: ID!, name: String!, orders: [Order!]! }
  type Order { id: ID!, total: Float! }
`;
const resolvers = {
  Query: { user: (_parent, { id }, ctx) => ctx.db.users.find(id) },
  User: { orders: (user, _args, ctx) => ctx.db.orders.byUser(user.id) },   // runs only if orders is asked for
};
// resolver arguments: (parent, args, context, info)
```

### Protecting the server
```
Limit query depth (e.g. 10) and complexity (cost per field x page size)
Cap first/last page sizes (e.g. max 100)
Disable introspection in production if the schema is private; allow-list persisted queries for public clients
Time out slow resolvers; rate limit by cost, not just by request
Check authorisation in resolvers or a shared layer for every object, not only at the entry field
```

### Federation (Apollo)
Each service owns part of the graph; the router joins entities by key.
```
# orders service
type Order @key(fields: "id") {
  id: ID!
  total: Decimal!
  customer: Customer!
}
type Customer @key(fields: "id", resolvable: false) { id: ID! }

# customers service
type Customer @key(fields: "id") {
  id: ID!
  name: String!
}
```

## Clients

### Calling GraphQL with fetch
```javascript
async function gql(query, variables) {
  const res = await fetch('https://api.example.com/graphql', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ query, variables }),
  });
  const { data, errors } = await res.json();
  if (errors?.length) throw new Error(errors.map((e) => e.message).join('; '));
  return data;
}
const { user } = await gql('query($id: ID!) { user(id: $id) { name } }', { id: '42' });
```
