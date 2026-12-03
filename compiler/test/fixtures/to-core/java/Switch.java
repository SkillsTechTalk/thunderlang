// check label: [[1], [2], [3], [7], [-1]]
// check tier: [["gold"], ["silver"], ["x"]]
// check withBreak: [[1], [2]]
public class Switch {
    public static String label(int n) {
        switch (n) {
            case 1:
                return "one";
            case 2:
            case 3:
                return "few";
            default:
                return "many";
        }
    }

    public static int tier(String name) {
        switch (name) {
            case "gold":
                return 3;
            case "silver":
                return 2;
            default:
                return 0;
        }
    }

    public static int withBreak(int n) {
        int r = 0;
        switch (n) {
            case 1:
                r = 10;
            case 2:
                r = r + 1;
                break;
        }
        return r;
    }
}
