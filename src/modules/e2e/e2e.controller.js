// HTTP layer for the E2E test API: read the request, call the service, send the response.
// Routes (in routes/e2e.routes.js), behind the E2E token and database checks:
//   POST /api/test/users  { runId, withPost? }  → a fresh logged-out user with its password
//   DELETE /api/test/runs/:runId               → removes every user of that run and their data
//   DELETE /api/test/runs/stale                → removes users left by runs that crashed before cleanup
import AppError from "../../core/AppError.js";
import { handle, ok } from "../../core/http.js";
import { ErrorCodes } from "../../utils/ErrorCodes.js";
import * as e2eService from "./e2e.service.js";

const readRunId = (value) => {
  const runId = e2eService.normalizeRunId(value);
  if (!runId) throw new AppError(400, "runId is required", ErrorCodes.VALIDATION_FAILED);
  return runId;
};

export const createTestUser = handle("Failed to create test user", async (req, res) => {
  const runId = readRunId(req.body?.runId);
  const user = await e2eService.createRunUser(runId, { withPost: req.body?.withPost === true });
  return ok(res, 201, "Test user created", { user });
});

export const deleteTestRun = handle("Failed to delete test run", async (req, res) => {
  const deletedUsers = await e2eService.deleteRunUsers(readRunId(req.params.runId));
  return ok(res, 200, "Test run deleted", { deletedUsers });
});

export const deleteStaleTestRuns = handle("Failed to delete stale test runs", async (req, res) => {
  const deletedUsers = await e2eService.deleteStaleRunUsers();
  return ok(res, 200, "Stale test runs deleted", { deletedUsers });
});
