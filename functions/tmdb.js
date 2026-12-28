exports.handler = async (event) => {
  const path = event.queryStringParameters?.path || "";
  if (!path.startsWith("/")) {
    return { statusCode: 400, body: JSON.stringify({ error: "Invalid path" }) };
  }

  const key = process.env.TMDB_API_KEY;
  if (!key) {
    return { statusCode: 500, body: JSON.stringify({ error: "Missing TMDB_API_KEY" }) };
  }

  const params = new URLSearchParams(event.queryStringParameters);
  params.delete("path");
  params.set("api_key", key);

  const url = `https://api.themoviedb.org/3${path}?${params.toString()}`;

  try {
    const res = await fetch(url);
    const data = await res.text();
    return {
      statusCode: res.status,
      headers: { "Content-Type": "application/json" },
      body: data
    };
  } catch {
    return { statusCode: 502, body: JSON.stringify({ error: "TMDB request failed" }) };
  }
};