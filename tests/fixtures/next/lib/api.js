import axios from "axios";
import { installAxiosTestMode } from "@uiwwsw/next-test-mode/axios";

// The one line an application adds: axios on the server uses node:http.
export const api = axios.create({ baseURL: "http://127.0.0.1:4181" });
installAxiosTestMode(api);
