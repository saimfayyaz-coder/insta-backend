// Every Todo query. Todos are keyed by the clientId the phone made, so retries hit the same todo.
import Todo from "../../models/Todo.js";

export const findForUser = (userId) => Todo.find({ userId }).sort({ createdAt: -1 });

// Creates or updates, so sending the same request twice is safe
export const upsert = (userId, clientId, fields) =>
  Todo.findOneAndUpdate({ userId, clientId }, fields, { new: true, upsert: true, runValidators: true });

export const remove = (userId, clientId) => Todo.deleteOne({ userId, clientId });
