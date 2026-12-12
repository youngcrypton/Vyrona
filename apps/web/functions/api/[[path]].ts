interface PagesEnv {
  VYRONA_API: {
    fetch(request: Request): Promise<Response>;
  };
}

interface PagesContext {
  request: Request;
  env: PagesEnv;
}

export async function onRequest(context: PagesContext): Promise<Response> {
  return context.env.VYRONA_API.fetch(context.request);
}
