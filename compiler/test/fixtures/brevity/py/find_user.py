def find_user(users, user_id):
    for u in users:
        if u.id == user_id:
            return u
    return None
