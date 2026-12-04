// check validUsername: [["ada"], [""], ["ab"], ["averyveryverylongname"], ["  ada  "]]
// check passwordScore: [["abc"], ["abcdefgh"], ["Abcdefgh12"], ["ABCDEFGHIJKL"]]
// check ageGroup: [[3], [12], [13], [19], [20], [64], [65], [-1]]
// check sameCode: [["A1", "A1"], ["A1", "a1"]]
// check isAdmin: [["admin"], ["Admin"], ["user"]]
public class Validation {
    public static boolean validUsername(String name) {
        String trimmed = name.trim();
        if (trimmed.isEmpty()) {
            return false;
        }
        return trimmed.length() >= 3 && trimmed.length() <= 16;
    }

    public static int passwordScore(String password) {
        int score = 0;
        if (password.length() >= 8) {
            score += 1;
        }
        if (password.length() >= 12) {
            score += 1;
        }
        if (!password.toLowerCase().equals(password)) {
            score += 1;
        }
        return score;
    }

    public static String ageGroup(int age) {
        if (age < 0) {
            throw new IllegalArgumentException("age cannot be negative");
        }
        if (age < 13) {
            return "child";
        } else if (age < 20) {
            return "teen";
        } else if (age < 65) {
            return "adult";
        }
        return "senior";
    }

    public static boolean sameCode(String a, String b) {
        return a == b;
    }

    public static boolean isAdmin(String role) {
        return role.equals("admin");
    }
}
