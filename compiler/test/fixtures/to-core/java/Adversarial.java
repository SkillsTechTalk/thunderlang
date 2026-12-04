// check halve: [[7], [-7], [0]]
// check remainder: [[7, 3], [-7, 3], [7, -3]]
// check bigProduct: [[50000, 50000], [3, 4]]
// check firstOf: [[[4, 5, 6]], [[]]]
// check countdown: [[3], [0]]
// check fractions: [[1.5, 2.0], [0.1, 0.2]]
// check grade: [[95], [85], [50]]
public class Adversarial {
    public static int halve(int n) {
        return n / 2;
    }

    public static int remainder(int a, int b) {
        return a % b;
    }

    public static int bigProduct(int a, int b) {
        return a * b;
    }

    public static int firstOf(int[] xs) {
        return xs[0];
    }

    public static int countdown(int n) {
        int steps = 0;
        while (n > 0) {
            n = n - 1;
            steps++;
        }
        return steps;
    }

    public static double fractions(double a, double b) {
        return a + b;
    }

    public static String grade(int score) {
        String letter = score >= 90 ? "A" : "B";
        if (score < 60) {
            letter = "F";
        }
        return letter;
    }
}
