// Whose room is in memory (BR-07). When a session expires, the room is kept for its owner and given back only
// if the same account signs in again. Signing out, or somebody else signing in, throws it away. Nothing is
// stored in the browser, so reloading the page also loses it.
export function createLayoutOwner(discard) {
  let owner = null; // the e-mail of the customer whose room this is
  return (session, { expired = false } = {}) => {
    if (!session.role && expired) return;
    if (session.role === 'Customer' && session.email === owner) return;
    discard();
    owner = session.role === 'Customer' ? session.email : null;
  };
}
