// /api/todos: list, save (create or update by clientId), delete
import { describe, test } from "node:test";

import { api } from "./setup/harness.js";
import { createLabeler } from "./helpers/snapshot.js";
import { createUser } from "./helpers/factory.js";
import Todo from "../src/models/Todo.js";

describe("todos", () => {
  test("create, update, list only mine newest first, delete twice", async (t) => {
    const L = createLabeler();
    const alice = await createUser("alice");
    const bob = await createUser("bob");
    const put = (who, clientId, body) =>
      api().put(`/api/todos/${clientId}`).set("Authorization", who.auth).send(body);
    const results = [];
    results.push(await put(alice, "t1", { title: " Buy milk ", description: "2 litres" }));
    await Todo.updateOne({ clientId: "t1" }, { createdAt: new Date(Date.now() - 60000) });
    results.push(await put(alice, "t2", { title: "Walk", description: "30 min", completed: "yes" }));
    results.push(await put(alice, "t1", { title: "Buy milk", description: "3 litres", completed: true }));
    await put(bob, "t1", { title: "Bob's", description: "not alice's" });
    results.push(await api().get("/api/todos").set("Authorization", alice.auth));
    results.push(await api().delete("/api/todos/t1").set("Authorization", alice.auth));
    results.push(await api().delete("/api/todos/t1").set("Authorization", alice.auth));
    results.push(await api().get("/api/todos").set("Authorization", bob.auth));
    t.assert.snapshot(results.map(L.response));
  });

  test("validation", async (t) => {
    const L = createLabeler();
    const alice = await createUser("alice");
    const results = {};
    for (const [name, body] of Object.entries({
      empty: {},
      blankTitle: { title: " ", description: "x" },
      noDescription: { title: "x" },
      numberTitle: { title: 5, description: "x" },
      tooLong: { title: "x".repeat(101), description: "x" },
    })) {
      results[name] = L.response(await api().put("/api/todos/t1").set("Authorization", alice.auth).send(body));
    }
    t.assert.snapshot(results);
  });
});
