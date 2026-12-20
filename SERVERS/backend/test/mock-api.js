// Isolated HTTP test harness. No real database, credentials or external requests.
const express = require("express");
const mongoose = require("mongoose");
const Reading = require("../src/models/Reading");
const Setting = require("../src/models/Setting");
const assert = require("node:assert/strict");
let rows = [],
  settings = { systemEnabled: true };
Object.defineProperty(mongoose.connection, "readyState", { get: () => 1 });
mongoose.connection.transaction = async (fn) => fn({});
Setting.findById = () => ({ lean: async () => settings });
Setting.findByIdAndUpdate = async (_, u) => Object.assign(settings, u.$set);
const matching = (f) =>
  rows.filter((r) =>
    Object.entries(f).every(([k, v]) =>
      v?.$exists === false ? r[k] === undefined : r[k] === v,
    ),
  );
Reading.findOne = (f) => ({
  sort: () => ({ session: () => ({ lean: async () => matching(f)[0] }) }),
});
Reading.find = (f) => ({
  sort: (o) => ({
    skip: (n) => ({
      limit: (l) => ({
        lean: async () => {
          const a = matching(f);
          return (o.createdAt === 1 ? a.reverse() : a).slice(n, n + l);
        },
      }),
    }),
  }),
});
Reading.countDocuments = async (f) => matching(f).length;
Reading.create = async (d) => {
  const doc = new Reading(d);
  await doc.validate();
  rows.unshift(doc.toObject());
  return doc;
};
Reading.insertMany = (ds) => Promise.all(ds.map((d) => Reading.create(d)));
const app = express();
app.use(require("cors")());
app.use(express.json());
app.get("/health", require("../src/controllers/health").get);
app.use("/api/settings", require("../src/routes/settings"));
app.use("/api/readings", require("../src/routes/readings"));
const server = app.listen(
  process.argv.includes("--serve") ? 5091 : 0,
  "127.0.0.1",
  async () => {
    if (process.argv.includes("--serve")) return;
    const url = "http://127.0.0.1:" + server.address().port + "/api/readings";
    const post = async (body, status = 201) => {
      const r = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      assert.equal(r.status, status);
      return (await r.json()).data;
    };
    try {
      const scan = (d, w) => ({
        binId: "BIN-01",
        readings: [
          { type: "dry", distanceCm: 3, fillLevel: d },
          { type: "wet", distanceCm: 3, fillLevel: w },
        ],
      });
      const both = await post(scan(100, 100));
      assert.equal(both[0].scanId, both[1].scanId);
      const repeat = await post(scan(99, 100));
      assert.equal(repeat[1].fullEventId, both[1].fullEventId);
      const next = await post({ readings: [scan(100, 0).readings[0]] });
      assert.notEqual(next[0].fullEventId, both[0].fullEventId);
      await post({ distanceCm: 15, fillLevel: 60 });
      await post({ readings: [] }, 400);
      await post(scan(101, 10), 400);
      const bad = scan(20, 30);
      bad.readings[1].type = "dry";
      await post(bad, 400);
      settings.systemEnabled = false;
      await post(scan(0, 0), 200);
      assert.equal(rows.length, 6);
      for (const [type, total] of [
        ["dry", 3],
        ["wet", 2],
        ["legacy", 1],
      ]) {
        const r = await (
          await fetch(url + "?type=" + type + "&limit=1")
        ).json();
        assert.equal(r.pagination.total, total);
        assert.equal(r.count, 1);
      }
      console.log("HTTP API checks passed with mock database");
    } finally {
      server.close();
    }
  },
);
