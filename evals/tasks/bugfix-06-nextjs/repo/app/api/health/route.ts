export function GET() {
  return Response.json({ ok: false, id: 6 }, { status: 500 });
}
