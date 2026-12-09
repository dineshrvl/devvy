import java.math.BigDecimal;
import java.math.MathContext;
import java.util.Map;

public class Main {
    static final Map<String, Double> METRES = Map.of(
        "mm", 0.001, "cm", 0.01, "m", 1.0, "km", 1000.0,
        "in", 0.0254, "ft", 0.3048, "yd", 0.9144, "mi", 1609.344);

    public static void main(String[] args) {
        DevvyTool.run((inputs, options) -> {
            Double from = METRES.get(DevvyTool.str(options, "from", "km")), to = METRES.get(DevvyTool.str(options, "to", "m"));
            if (from == null || to == null) throw new IllegalArgumentException("Unknown unit: use one of " + String.join(", ", METRES.keySet()) + ".");
            String value = DevvyTool.str(inputs, "value", "").trim();
            double v;
            try { v = Double.parseDouble(value); } catch (NumberFormatException e) { throw new IllegalArgumentException("\"" + value + "\" is not a number."); }
            return new BigDecimal(v * from / to).round(new MathContext(12)).stripTrailingZeros().toPlainString();
        });
    }
}
