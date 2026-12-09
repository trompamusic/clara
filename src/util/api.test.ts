import { Api } from "./api";

test("adds scores through the active session fetch", async () => {
  const authFetch = jest.fn().mockResolvedValue({
    ok: true,
    json: async () => ({ status: "queued" }),
  });
  await new Api(authFetch).addScore("score");
  expect(authFetch).toHaveBeenCalledWith(
    expect.stringMatching(/\/api\/add$/),
    expect.objectContaining({
      method: "POST",
      body: JSON.stringify({ score: "score" }),
    }),
  );
});

test("reports rejected requests to the caller", async () => {
  const authFetch = jest.fn().mockResolvedValue({ ok: false, status: 401 });
  await expect(new Api(authFetch).addScore("score")).rejects.toThrow("401");
});
