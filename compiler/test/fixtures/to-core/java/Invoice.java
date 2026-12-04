// check sumCents: [[[100, 250, 399]], [[]], [[5]]]
// check countOver: [[[100, 250, 399], 200], [[], 1]]
// check largest: [[[3, 9, 2]], [[-5, -1, -9]]]
// check lateFeeCents: [[10000, 0], [10000, 15], [10000, 45], [999, 31]]
// check printLines: [[[100, 250]], [[]]]
// check average: [[[10, 20, 31]], [[7]]]
import java.util.List;

public class Invoice {
    public static int sumCents(int[] lines) {
        int total = 0;
        for (int cents : lines) {
            total += cents;
        }
        return total;
    }

    public static int countOver(List<Integer> amounts, int limit) {
        int count = 0;
        for (int i = 0; i < amounts.size(); i++) {
            if (amounts.get(i) > limit) {
                count++;
            }
        }
        return count;
    }

    public static int largest(int[] values) {
        int best = values[0];
        for (int v : values) {
            best = Math.max(best, v);
        }
        return best;
    }

    public static int lateFeeCents(int balanceCents, int daysLate) {
        if (daysLate <= 0) {
            return 0;
        }
        if (daysLate > 30) {
            return balanceCents * 5 / 100;
        }
        return balanceCents * 2 / 100;
    }

    public static void printLines(int[] lines) {
        for (int i = 0; i < lines.length; i++) {
            System.out.println("line " + (i + 1) + ": " + lines[i]);
        }
        System.out.println("lines: " + lines.length);
    }

    public static int average(int[] values) {
        return sumCents(values) / values.length;
    }
}
