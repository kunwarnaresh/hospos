/** An expected failure whose message is safe to show the person. */
export class ApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

export const signedOut = () => new ApiError(401, 'Sign in to continue.');
