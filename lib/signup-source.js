/**
 * Where a sign-up came from: 'website' or 'app'.
 * Browsers always send an Origin header with a POST; the mobile app's requests never have one,
 * so this also works for app versions that are already installed.
 */
export function signupSourceOf(request) {
  return request.headers.get('origin') || request.headers.get('referer') ? 'website' : 'app';
}
