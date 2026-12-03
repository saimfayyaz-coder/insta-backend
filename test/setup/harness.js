// Shared setup for every test file: in-memory MongoDB, faked outside services, and the app.
import { after, before, beforeEach } from "node:test";
import { Writable } from "node:stream";
import mongoose from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import request from "supertest";
import { v2 as cloudinary } from "cloudinary";
import { Messaging } from "firebase-admin/messaging";

import app from "../../src/app.js";

// Calls the app made to outside services, so tests can check them
export const calls = { uploads: [], deletes: [], pushes: [] };

let uploadCount = 0;

// Cloudinary: uploads succeed with a predictable url, nothing leaves the machine
cloudinary.uploader.upload_stream = (options, callback) =>
  new Writable({
    write(chunk, encoding, next) {
      next();
    },
    final(done) {
      uploadCount += 1;
      const publicId = `${options.folder}/fake-${uploadCount}`;
      calls.uploads.push(publicId);
      callback(null, { secure_url: `https://cdn.test/${publicId}.webp`, public_id: publicId });
      done();
    },
  });

cloudinary.uploader.destroy = async (publicId) => {
  calls.deletes.push(publicId);
  return { result: "ok" };
};

// Firebase: record the push instead of sending it
Messaging.prototype.send = async function send(message) {
  calls.pushes.push(message);
  return "fake-message-id";
};

let mongo;

// A replica set so code that uses transactions behaves as it does on Atlas
before(async () => {
  mongo = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(mongo.getUri("instagram_test"));
  // Unique indexes must exist before tests rely on duplicate-key errors
  await Promise.all(Object.values(mongoose.models).map((model) => model.syncIndexes()));
});

beforeEach(async () => {
  const collections = await mongoose.connection.db.collections();
  await Promise.all(collections.map((collection) => collection.deleteMany({})));
  uploadCount = 0;
  calls.uploads.length = 0;
  calls.deletes.length = 0;
  calls.pushes.length = 0;
});

after(async () => {
  await mongoose.disconnect();
  await mongo?.stop();
});

export const api = () => request(app);
