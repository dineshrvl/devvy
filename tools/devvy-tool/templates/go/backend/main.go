package main

import (
	"fmt"
	"strconv"
	"strings"

	"base-convert/devvy"
)

func validBase(b int) bool { return b == 2 || b == 8 || b == 10 || b == 16 }

func main() {
	devvy.Run(func(inputs, options map[string]any) (any, error) {
		from, err1 := strconv.Atoi(devvy.Text(options, "from"))
		to, err2 := strconv.Atoi(devvy.Text(options, "to"))
		if err1 != nil || err2 != nil || !validBase(from) || !validBase(to) {
			return nil, fmt.Errorf("bases must be 2, 8, 10 or 16")
		}
		value := strings.TrimSpace(devvy.Text(inputs, "value"))
		n, err := strconv.ParseInt(value, from, 64)
		if err != nil {
			return nil, fmt.Errorf("%q is not a base-%d number", value, from)
		}
		return strconv.FormatInt(n, to), nil
	})
}
