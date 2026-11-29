export class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

async function request(path, options = {}) {
  let response;
  try {
    response = await fetch(path, {
      ...options,
      headers: {
        Accept: "application/json",
        ...options.headers
      }
    });
  } catch {
    throw new ApiError(0, "NETWORK_ERROR", "Could not reach CloudLog. Check that the Worker is running.");
  }

  let body;
  try {
    body = await response.json();
  } catch {
    throw new ApiError(response.status, "INVALID_RESPONSE", "The server returned an unreadable response.");
  }

  if (!response.ok || !body.success) {
    throw new ApiError(
      response.status,
      body.error?.code || "REQUEST_FAILED",
      body.error?.message || `Request failed with status ${response.status}.`
    );
  }

  return body.data;
}

function queryString(values) {
  const parameters = new URLSearchParams();
  Object.entries(values).forEach(([key, value]) => {
    if (value !== "" && value !== null && value !== undefined) {
      parameters.set(key, value);
    }
  });
  const query = parameters.toString();
  return query ? `?${query}` : "";
}

export const cloudLogApi = {
  listDatasets() {
    return request("/api/datasets");
  },

  uploadDataset(file) {
    const formData = new FormData();
    formData.append("file", file, file.name);
    return request("/api/datasets", { method: "POST", body: formData });
  },

  deleteDataset(id) {
    return request(`/api/datasets/${encodeURIComponent(id)}`, { method: "DELETE" });
  },

  getStats(id, filters) {
    return request(`/api/datasets/${encodeURIComponent(id)}/stats${queryString(filters)}`);
  },

  getLogs(id, filters, pagination = {}) {
    return request(`/api/datasets/${encodeURIComponent(id)}/logs${queryString({ ...filters, ...pagination })}`);
  },

  getErrors(id, filters) {
    return request(`/api/datasets/${encodeURIComponent(id)}/errors${queryString(filters)}`);
  },

  getTimeline(id, filters) {
    return request(`/api/datasets/${encodeURIComponent(id)}/timeline${queryString(filters)}`);
  },

  getAnomalies(id, filters) {
    return request(`/api/datasets/${encodeURIComponent(id)}/anomalies${queryString(filters)}`);
  }
};
