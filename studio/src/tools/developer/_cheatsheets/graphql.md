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
