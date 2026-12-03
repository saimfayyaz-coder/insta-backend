// The rules for todos. No req/res here, and no database queries: those are in the repository.
import * as todoRepo from "./todo.repository.js";

const formatTodo = (todo) => ({
  clientId: todo.clientId,
  title: todo.title,
  description: todo.description,
  completed: todo.completed,
  updatedAt: todo.updatedAt,
});

export const getTodos = async (userId) => (await todoRepo.findForUser(userId)).map(formatTodo);

// fields is what todo.validation's readTodo returned
export const saveTodo = async (userId, clientId, fields) =>
  formatTodo(await todoRepo.upsert(userId, clientId, fields));

// Succeeds even if the todo is already gone, so a retried delete doesn't fail
export const deleteTodo = (userId, clientId) => todoRepo.remove(userId, clientId);
