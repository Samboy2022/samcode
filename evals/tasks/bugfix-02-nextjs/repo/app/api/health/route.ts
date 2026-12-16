export function GET() {
  return Response.json({ ok: false, id: 2 }, { status: 500 });
}
