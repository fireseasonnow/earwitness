import type { APIRoute } from "astro";
import { isOperatorKey, operatorCookie, operatorDigest } from "../lib/operator";

export const prerender = false;

export const GET: APIRoute = ({ url }) => {
  const key = url.searchParams.get("key");
  if (!isOperatorKey(key, operatorDigest())) {
    return new Response("Not found", {
      status: 404,
      headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" },
    });
  }
  return new Response(null, {
    status: 303,
    headers: { location: "/", "set-cookie": operatorCookie(key!), "cache-control": "no-store" },
  });
};
