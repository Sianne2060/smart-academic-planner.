import { useEffect, useState } from "react";
import axios from "axios";

export function api(method, path, data) {
  const user = JSON.parse(localStorage.getItem("user"));
  return axios({
    method,
    url: `http://localhost:5000/api${path}`,
    data,
    headers: { Authorization: `Bearer ${user?.token}` },
  });
}

export function errorMessage(err) {
  if (err.response?.status === 401) {
    localStorage.removeItem("user");
    window.location.href = "/login";
  }
  return err.response?.data?.error || "Something went wrong";
}

export function useApiData(path, refreshKey = 0) {
  const [state, setState] = useState({ data: null, error: "", loading: true });

  useEffect(() => {
    let cancelled = false;

    api("get", path)
      .then((res) => {
        if (!cancelled) setState({ data: res.data, error: "", loading: false });
      })
      .catch((err) => {
        if (!cancelled) setState({ data: null, error: errorMessage(err), loading: false });
      });

    return () => {
      cancelled = true;
    };
  }, [path, refreshKey]);

  return state;
}