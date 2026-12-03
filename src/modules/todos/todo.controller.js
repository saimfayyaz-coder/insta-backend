// HTTP layer for todos: read the request, call the service, send the response.
// Routes (in routes/todo.routes.js): GET /api/todos, PUT and DELETE /api/todos/:clientId
import { handle, ok } from "../../core/http.js";
import { readTodo } from "./todo.validation.js";
import * as todoService from "./todo.service.js";

const SERVER_ERROR = "Internal server error";

export const getTodos = handle(SERVER_ERROR, async (req, res) => {
  const todos = await todoService.getTodos(req.user._id);
  return ok(res, 200, "Todos fetched", { todos });
});

export const saveTodo = handle(SERVER_ERROR, async (req, res) => {
  const todo = await todoService.saveTodo(req.user._id, req.params.clientId, readTodo(req.body));
  return ok(res, 200, "Todo saved", { todo });
});

export const deleteTodo = handle(SERVER_ERROR, async (req, res) => {
  await todoService.deleteTodo(req.user._id, req.params.clientId);
  return ok(res, 200, "Todo deleted");
});
