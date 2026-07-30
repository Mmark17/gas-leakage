import { getSession } from '../../lib/auth.js';

export default async function handler(req, res) {
  const session = getSession(req);
  if (!session) return res.status(200).json({ loggedIn: false });
  return res.status(200).json({ loggedIn: true, ...session });
}
