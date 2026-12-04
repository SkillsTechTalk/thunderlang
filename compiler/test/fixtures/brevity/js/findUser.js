function findUser(users, id) {
  for (const u of users) {
    if (u.id === id) return u;
  }
  return null;
}
