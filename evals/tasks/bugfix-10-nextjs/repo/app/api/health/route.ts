export function GET() {
  return Response.json({ ok: false, id: 10 }, { status: 500 });
}
