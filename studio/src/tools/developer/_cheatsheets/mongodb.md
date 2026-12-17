---
lang: javascript
docs: MongoDB manual | https://www.mongodb.com/docs/manual/
docs: mongosh | https://www.mongodb.com/docs/mongodb-shell/
---
MongoDB 7/8 in mongosh (JavaScript syntax). Examples are for copying; Database Studio connects to MongoDB.

## Connect

### mongosh
```shell
mongosh "mongodb://localhost:27017/shop"
mongosh "mongodb+srv://app:secret@cluster0.example.mongodb.net/shop"
mongosh --eval 'db.orders.countDocuments()' shop
```

### Databases and collections
```
show dbs
use shop                      // switches (creates on first write)
show collections
db.getCollectionNames()
db.orders.stats().size
db.createCollection("events", { timeseries: { timeField: "ts", metaField: "source" } })
db.orders.drop()
```

## Create, read, update, delete

### Insert
```
db.users.insertOne({ name: "Ada", email: "ada@example.com", tags: ["admin"], createdAt: new Date() })
db.users.insertMany([{ name: "Lin" }, { name: "Grace", age: 85 }])
```

### Find
```
db.users.find({ name: "Ada" })
db.users.findOne({ _id: ObjectId("665f1c2e9b1e8a3d4c5b6a71") })
db.users.find({ age: { $gte: 18, $lt: 65 } }, { name: 1, email: 1, _id: 0 })   // projection
db.users.find().sort({ createdAt: -1 }).skip(20).limit(10)
db.users.countDocuments({ tags: "admin" })
db.users.distinct("country")
```

### Query operators
```
{ status: { $in: ["paid", "shipped"] } }
{ status: { $ne: "cancelled" } }
{ $or: [{ age: { $lt: 18 } }, { vip: true }] }
{ email: { $exists: false } }
{ name: { $regex: "^ad", $options: "i" } }
{ tags: { $all: ["a", "b"] } }                     // array contains both
{ items: { $elemMatch: { sku: "A-1", qty: { $gt: 2 } } } }
{ "address.city": "London" }                        // nested field
{ $expr: { $gt: ["$spent", "$budget"] } }           // compare two fields
```

### Update
```
db.users.updateOne({ _id: id }, { $set: { email: "new@example.com" }, $currentDate: { updatedAt: true } })
db.users.updateMany({ plan: "free" }, { $inc: { credits: 10 } })
db.users.updateOne({ _id: id }, { $push: { tags: "beta" } })
db.users.updateOne({ _id: id }, { $addToSet: { tags: "beta" }, $pull: { tags: "old" } })
db.users.updateOne({ _id: id }, { $unset: { tempField: "" } })
db.users.updateOne({ email: "x@example.com" }, { $set: { name: "X" } }, { upsert: true })
db.users.findOneAndUpdate({ _id: id }, { $inc: { n: 1 } }, { returnDocument: "after" })
```

### Delete and replace
```
db.users.deleteOne({ _id: id })
db.users.deleteMany({ lastLogin: { $lt: new Date("2024-01-01") } })
db.users.replaceOne({ _id: id }, { name: "Ada", email: "ada@example.com" })
```

## Aggregation

### Group and sum
```
db.orders.aggregate([
  { $match: { status: "paid", createdAt: { $gte: ISODate("2026-01-01") } } },
  { $group: { _id: "$customerId", total: { $sum: "$amount" }, orders: { $count: {} } } },
  { $sort: { total: -1 } },
  { $limit: 10 }
])
```

### Join with $lookup and reshape
```
db.orders.aggregate([
  { $lookup: { from: "users", localField: "customerId", foreignField: "_id", as: "customer" } },
  { $unwind: "$customer" },
  { $project: { _id: 0, orderId: "$_id", amount: 1, customer: "$customer.name" } }
])
```

### Unwind arrays and group by date
```
db.orders.aggregate([
  { $unwind: "$items" },
  { $group: {
      _id: { month: { $dateToString: { format: "%Y-%m", date: "$createdAt" } }, sku: "$items.sku" },
      qty: { $sum: "$items.qty" } } },
  { $sort: { "_id.month": 1, qty: -1 } }
])
```

### Facets: several results in one pass
```
db.products.aggregate([
  { $match: { active: true } },
  { $facet: {
      byCategory: [{ $sortByCount: "$category" }],
      priceStats: [{ $group: { _id: null, avg: { $avg: "$price" }, max: { $max: "$price" } } }]
  } }
])
```

## Indexes and admin

### Indexes
```
db.users.createIndex({ email: 1 }, { unique: true })
db.orders.createIndex({ customerId: 1, createdAt: -1 })      // compound
db.sessions.createIndex({ createdAt: 1 }, { expireAfterSeconds: 3600 })   // TTL
db.articles.createIndex({ title: "text", body: "text" })
db.orders.getIndexes()
db.orders.dropIndex("customerId_1_createdAt_-1")
db.orders.find({ customerId: 42 }).explain("executionStats")
```

### Users and operations
```
db.createUser({ user: "app", pwd: passwordPrompt(), roles: [{ role: "readWrite", db: "shop" }] })
db.currentOp({ active: true, secs_running: { $gt: 5 } })
db.killOp(12345)
db.serverStatus().connections
```

### Backup and import
```shell
mongodump --uri "mongodb://localhost/shop" --out backup/
mongorestore --uri "mongodb://localhost" backup/
mongoexport --db shop --collection orders --type=csv --fields _id,amount --out orders.csv
mongoimport --db shop --collection users --file users.json --jsonArray
```

## Updates in depth

### Arrays: $each, $slice, positional and arrayFilters
```
db.users.updateOne({ _id: id }, { $push: { recent: { $each: ["a", "b"], $position: 0, $slice: 10 } } })  // keep last 10
db.users.updateOne({ _id: id }, { $pop: { recent: 1 } })                       // remove last element
db.orders.updateOne({ _id: id, "items.sku": "A-1" }, { $inc: { "items.$.qty": 1 } })   // first matching element
db.orders.updateOne({ _id: id }, { $set: { "items.$[].checked": true } })     // every element
db.orders.updateMany({}, { $set: { "items.$[big].flag": "bulk" } }, { arrayFilters: [{ "big.qty": { $gte: 100 } }] })
db.orders.updateOne({ _id: id }, { $pull: { items: { qty: 0 } } })           // remove matching elements
```

### Update with an aggregation pipeline
Compute a field from other fields in the same document.
```
db.orders.updateMany({ total: { $exists: false } }, [
  { $set: { total: { $sum: { $map: { input: "$items", in: { $multiply: ["$$this.qty", "$$this.price"] } } } } } },
  { $set: { size: { $cond: [{ $gte: ["$total", 100] }, "large", "small"] } } },
  { $unset: "draft" }
])
```

### bulkWrite
```
db.products.bulkWrite([
  { insertOne: { document: { sku: "C-3", price: 5 } } },
  { updateOne: { filter: { sku: "A-1" }, update: { $inc: { stock: -1 } } } },
  { updateOne: { filter: { sku: "Z-9" }, update: { $set: { price: 7 } }, upsert: true } },
  { deleteMany: { filter: { discontinued: true } } }
], { ordered: false })   // unordered: keep going after an error, may run in parallel
```

## Queries in depth

### Cursor pagination by _id or a sort key
Faster than skip() on large collections.
```
const page = db.orders.find({ status: "paid" }).sort({ _id: 1 }).limit(50).toArray()
const lastId = page.at(-1)._id
db.orders.find({ status: "paid", _id: { $gt: lastId } }).sort({ _id: 1 }).limit(50)
// on a non-unique key, sort and filter on (createdAt, _id):
db.orders.find({ $or: [{ createdAt: { $lt: lastAt } }, { createdAt: lastAt, _id: { $lt: lastId } }] })
  .sort({ createdAt: -1, _id: -1 }).limit(50)
```

### Dates, ObjectIds and types
```
ISODate("2026-03-14T09:30:00Z")
ObjectId("665f1c2e9b1e8a3d4c5b6a71").getTimestamp()       // creation time is inside the id
db.events.find({ ts: { $gte: new Date(Date.now() - 24 * 3600 * 1000) } })   // last 24 hours
db.users.find({ age: { $type: "string" } })                // find badly typed values
NumberDecimal("19.99"); NumberLong(42); UUID()
```

### Text search and regex
```
db.articles.find({ $text: { $search: "postgres -mysql \"query plan\"" } }, { score: { $meta: "textScore" } })
  .sort({ score: { $meta: "textScore" } })
db.users.find({ email: /@example\.com$/i })               // anchored regex can use an index when case-sensitive
// Atlas Search ($search stage) for relevance, fuzzy matching and autocomplete
```

## Aggregation in depth

### Stage reference
```
$match       filter (put it first so indexes are used)
$project     choose or compute fields; $addFields / $set add without dropping others
$group       _id is the key; $sum $avg $min $max $first $last $push $addToSet $count
$sort        $limit $skip
$unwind      one document per array element (preserveNullAndEmptyArrays: true keeps empties)
$lookup      left outer join; pipeline form for conditions
$facet       several pipelines on the same input
$bucket      $bucketAuto  histogram-style groups
$setWindowFields   running totals, ranks, moving averages
$replaceRoot / $replaceWith   promote a sub-document
$merge / $out      write the results to a collection
$sample      random documents;  $count  number of documents
```

### Running totals and ranks with $setWindowFields
```
db.sales.aggregate([
  { $setWindowFields: {
      partitionBy: "$store",
      sortBy: { day: 1 },
      output: {
        runningTotal: { $sum: "$amount", window: { documents: ["unbounded", "current"] } },
        movingAvg7: { $avg: "$amount", window: { range: [-6, 0], unit: "day" } },
        rank: { $rank: {} }
      }
  } }
])
```

### $lookup with a pipeline and conditions
```
db.customers.aggregate([
  { $lookup: {
      from: "orders",
      let: { cid: "$_id" },
      pipeline: [
        { $match: { $expr: { $and: [{ $eq: ["$customerId", "$$cid"] }, { $eq: ["$status", "paid"] }] } } },
        { $sort: { createdAt: -1 } },
        { $limit: 3 },
        { $project: { _id: 0, amount: 1, createdAt: 1 } }
      ],
      as: "recentPaid"
  } },
  { $match: { "recentPaid.0": { $exists: true } } }        // only customers with at least one
])
```

### Group by time, buckets and conditional sums
```
db.orders.aggregate([
  { $group: {
      _id: { $dateTrunc: { date: "$createdAt", unit: "week", timezone: "Europe/London" } },
      orders: { $sum: 1 },
      paid: { $sum: { $cond: [{ $eq: ["$status", "paid"] }, "$amount", 0] } },
      customers: { $addToSet: "$customerId" }
  } },
  { $set: { uniqueCustomers: { $size: "$customers" } } },
  { $unset: "customers" },
  { $sort: { _id: 1 } }
])
db.orders.aggregate([{ $bucket: { groupBy: "$amount", boundaries: [0, 50, 100, 500], default: "500+", output: { n: { $sum: 1 } } } }])
```

### Write results and materialised views
```
db.orders.aggregate([
  { $group: { _id: "$customerId", lifetime: { $sum: "$amount" } } },
  { $merge: { into: "customer_stats", on: "_id", whenMatched: "replace", whenNotMatched: "insert" } }
])
db.createView("paid_orders", "orders", [{ $match: { status: "paid" } }])
```

## Schema, transactions and change streams

### Schema validation
```
db.createCollection("users", {
  validator: { $jsonSchema: {
    bsonType: "object",
    required: ["email", "createdAt"],
    properties: {
      email: { bsonType: "string", pattern: "^.+@.+$" },
      age: { bsonType: "int", minimum: 0 },
      plan: { enum: ["free", "pro"] }
    }
  } },
  validationLevel: "moderate"          // existing invalid documents can still be updated
})
db.runCommand({ collMod: "users", validator: { /* ... */ } })
```

### Transactions
Need a replica set or sharded cluster (Atlas always is).
```
const session = db.getMongo().startSession()
const shop = session.getDatabase("shop")
try {
  session.startTransaction({ writeConcern: { w: "majority" } })
  shop.accounts.updateOne({ _id: "a" }, { $inc: { balance: -100 } })
  shop.accounts.updateOne({ _id: "b" }, { $inc: { balance: 100 } })
  session.commitTransaction()
} catch (e) {
  session.abortTransaction()
  throw e
} finally {
  session.endSession()
}
```

### Change streams
```
const cs = db.orders.watch([{ $match: { operationType: { $in: ["insert", "update"] } } }], { fullDocument: "updateLookup" })
while (cs.hasNext()) { const ev = cs.next(); print(ev.operationType, ev.documentKey._id) }
// store ev._id (the resume token) and pass { resumeAfter: token } to continue after a restart
```

### Read and write concerns
```
db.orders.insertOne(doc, { writeConcern: { w: "majority", wtimeout: 5000 } })
db.orders.find().readConcern("majority")
db.getMongo().setReadPref("secondaryPreferred")          // read from replicas when possible
rs.status(); rs.conf(); db.hello().isWritablePrimary
```

## Drivers

### Node.js driver
```
import { MongoClient, ObjectId } from "mongodb";
const client = new MongoClient(process.env.MONGODB_URI, { maxPoolSize: 20 });   // one client per app
await client.connect();
const orders = client.db("shop").collection("orders");
const doc = await orders.findOne({ _id: new ObjectId(id) });
const list = await orders.find({ status: "paid" }).sort({ createdAt: -1 }).limit(20).toArray();
const { insertedId } = await orders.insertOne({ amount: 10, createdAt: new Date() });
for await (const o of orders.find({}).batchSize(500)) { /* stream a large result */ }
await client.close();
```

### Java driver and Spring Data
```
// Java sync driver
MongoClient client = MongoClients.create(System.getenv("MONGODB_URI"));
MongoCollection<Document> orders = client.getDatabase("shop").getCollection("orders");
orders.find(and(eq("status", "paid"), gte("amount", 100))).sort(descending("createdAt")).limit(10)
      .forEach(d -> System.out.println(d.toJson()));
orders.updateOne(eq("_id", id), combine(set("status", "shipped"), currentDate("updatedAt")));

// Spring Data MongoDB
@Document("orders") record Order(@Id String id, String status, BigDecimal amount) {}
interface OrderRepo extends MongoRepository<Order, String> {
  List<Order> findByStatusOrderByAmountDesc(String status);
  @Query("{ 'amount': { $gte: ?0 } }") List<Order> big(BigDecimal min);
}
```

### Python (PyMongo)
```python
from pymongo import MongoClient, ASCENDING
client = MongoClient(os.environ["MONGODB_URI"])
orders = client.shop.orders
orders.create_index([("customerId", ASCENDING), ("createdAt", -1)])
for o in orders.find({"status": "paid"}, {"_id": 0, "amount": 1}).limit(5):
    print(o)
orders.update_one({"_id": oid}, {"$set": {"status": "shipped"}}, upsert=False)
total = list(orders.aggregate([{"$group": {"_id": None, "sum": {"$sum": "$amount"}}}]))
```

## Performance

### Read explain output
```
db.orders.find({ customerId: 42, status: "paid" }).sort({ createdAt: -1 }).explain("executionStats")
// winningPlan.stage: IXSCAN good, COLLSCAN means no usable index
// executionStats.totalDocsExamined vs nReturned: close to 1:1 is ideal
// SORT stage in memory means the index does not cover the sort
db.orders.aggregate([...]).explain("executionStats")
db.setProfilingLevel(1, { slowms: 100 }); db.system.profile.find().sort({ ts: -1 }).limit(5)
```

### Index design (ESR rule)
Order compound index fields: Equality first, then Sort, then Range.
```
// query: { customerId: 42, createdAt: { $gte: d } } sorted by { createdAt: -1 }
db.orders.createIndex({ customerId: 1, createdAt: -1 })
db.orders.createIndex({ status: 1 }, { partialFilterExpression: { status: "pending" } })   // small partial index
db.users.createIndex({ email: 1 }, { unique: true, collation: { locale: "en", strength: 2 } })   // case-insensitive
db.orders.createIndex({ "items.sku": 1 })                    // multikey index on an array field
db.orders.hideIndex("status_1")                              // test the impact before dropping
```
