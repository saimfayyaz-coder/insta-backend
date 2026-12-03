// HTTP layer for locations: read the request, call the service, send the response.
// Routes (in routes/location.routes.js): /api/location/me, /users, /saved, /saved/:locationId, /users/:userId/saved.
// These routes answer errors with code null, as they always have.
import { handle, ok } from "../../core/http.js";
import { readLiveLocation, readSavedLocation, readSavedPage } from "./location.validation.js";
import * as locationService from "./location.service.js";

const SERVER_ERROR = "Internal server error";
const legacy = { legacyNullCode: true };

export const saveMyLocation = handle(
  SERVER_ERROR,
  async (req, res) => {
    const location = await locationService.saveMyLocation(req.user._id, readLiveLocation(req.body));
    return ok(res, 200, "Location saved successfully", { location });
  },
  legacy,
);

export const getMyLocation = handle(
  SERVER_ERROR,
  async (req, res) => {
    const location = await locationService.getMyLocation(req.user._id);
    if (!location) {
      return ok(res, 200, "Location not set", { location: null, hasSetLocation: false });
    }
    return ok(res, 200, "Location fetched successfully", { location, hasSetLocation: true });
  },
  legacy,
);

export const getAllUsersLocations = handle(
  SERVER_ERROR,
  async (req, res) => {
    const users = await locationService.getOthersLocations(req.user._id);
    return ok(res, 200, "Users locations fetched successfully", { users });
  },
  legacy,
);

export const saveLocation = handle(
  SERVER_ERROR,
  async (req, res) => {
    const location = await locationService.savePlace(req.user._id, readSavedLocation(req.body));
    return ok(res, 201, "Location saved successfully", { location });
  },
  legacy,
);

export const getMySavedLocations = handle(
  SERVER_ERROR,
  async (req, res) => {
    const locations = await locationService.getMyPlaces(req.user._id);
    return ok(res, 200, "Saved locations fetched successfully", { locations });
  },
  legacy,
);

export const deleteSavedLocation = handle(
  SERVER_ERROR,
  async (req, res) => {
    await locationService.deletePlace(req.user._id, req.params.locationId);
    return ok(res, 200, "Location deleted successfully");
  },
  legacy,
);

export const getUserSavedLocations = handle(
  SERVER_ERROR,
  async (req, res) => {
    const data = await locationService.getUserPlaces(req.params.userId, readSavedPage(req.query));
    return ok(res, 200, "User locations fetched successfully", data);
  },
  legacy,
);
