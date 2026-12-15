# Put the load on several machines

For more load, or load from several places, add **load nodes**: machines you can reach over SSH.

1. **Load nodes (SSH)…** › add a node: host, user, key or password. A jump host is optional.
2. **Test connection**, then **Install k6** on the node (checked by its checksum on the node).
3. Run with nodes:
   - a k6 script: **Run on load nodes…** above it (choose the nodes and their shares)
   - a suite step: `on: us-east=60, eu-west=40` (node names or labels with weights)

Every node starts at the same moment, results stream back live, and the Run page shows each node.

These options are in **Advanced** mode (the gear in the side bar title).
