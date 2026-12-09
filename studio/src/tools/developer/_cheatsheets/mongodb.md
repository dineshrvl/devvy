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
