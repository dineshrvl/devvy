import { defineTool, type HelpDoc, type Mode, type OptionSpec } from '~/core/types';
import { kv, need, sig } from './_util';

export interface Unit { id: string; label: string; symbol: string; /** Multiply by this to get the base unit. */ f: number; /** Offset for temperature: base = value * f + o. */ o?: number; /** Reciprocal unit, such as L/100 km against km/L: base = f / value. */ inv?: boolean }
export interface UnitGroup { id: string; name: string; from: string; to: string; value: number; units: Unit[] }

const u = (id: string, label: string, symbol: string, f: number, o?: number): Unit => ({ id, label, symbol, f, o });
const inv = (id: string, label: string, symbol: string, f: number): Unit => ({ id, label, symbol, f, inv: true });
const G = 9.80665, LB = 0.45359237, FT = 0.3048, IN = 0.0254, GAL = 3.785411784, UKGAL = 4.54609;

export const GROUPS: UnitGroup[] = [
  { id: 'length', name: 'Length', from: 'm', to: 'ft', value: 1, units: [
    u('ang', 'Ångström', 'Å', 1e-10), u('nm', 'Nanometre', 'nm', 1e-9), u('um', 'Micrometre', 'µm', 1e-6), u('mm', 'Millimetre', 'mm', 1e-3), u('cm', 'Centimetre', 'cm', 1e-2), u('m', 'Metre', 'm', 1), u('km', 'Kilometre', 'km', 1e3),
    u('mil', 'Thou (mil)', 'mil', 0.0000254), u('in', 'Inch', 'in', 0.0254), u('ft', 'Foot', 'ft', 0.3048), u('yd', 'Yard', 'yd', 0.9144), u('mi', 'Mile', 'mi', 1609.344), u('fathom', 'Fathom', 'ftm', 1.8288), u('furlong', 'Furlong', 'fur', 201.168), u('nmi', 'Nautical mile', 'nmi', 1852),
    u('au', 'Astronomical unit', 'au', 149597870700), u('ly', 'Light year', 'ly', 9460730472580800), u('pc', 'Parsec', 'pc', 3.0856775814913673e16)] },
  { id: 'weight', name: 'Weight', from: 'kg', to: 'lb', value: 1, units: [
    u('ug', 'Microgram', 'µg', 1e-9), u('mg', 'Milligram', 'mg', 1e-6), u('g', 'Gram', 'g', 1e-3), u('kg', 'Kilogram', 'kg', 1), u('t', 'Tonne', 't', 1e3),
    u('oz', 'Ounce', 'oz', 0.028349523125), u('lb', 'Pound', 'lb', 0.45359237), u('st', 'Stone', 'st', 6.35029318), u('ton-us', 'US ton (short)', 'ton', 907.18474), u('ton-uk', 'UK ton (long)', 'ton', 1016.0469088),
    u('ct', 'Carat', 'ct', 0.0002), u('ozt', 'Troy ounce', 'oz t', 0.0311034768), u('tola', 'Tola', 'tola', 0.0116638038), u('gr', 'Grain', 'gr', 0.00006479891), u('q', 'Quintal', 'q', 100), u('u', 'Atomic mass unit', 'u', 1.6605390666e-27)] },
  { id: 'area', name: 'Area', from: 'm2', to: 'ft2', value: 100, units: [
    u('mm2', 'Square millimetre', 'mm²', 1e-6), u('cm2', 'Square centimetre', 'cm²', 1e-4), u('m2', 'Square metre', 'm²', 1), u('ha', 'Hectare', 'ha', 1e4), u('km2', 'Square kilometre', 'km²', 1e6),
    u('in2', 'Square inch', 'in²', 0.00064516), u('ft2', 'Square foot', 'ft²', 0.09290304), u('yd2', 'Square yard', 'yd²', 0.83612736), u('ac', 'Acre', 'ac', 4046.8564224), u('mi2', 'Square mile', 'mi²', 2589988.110336), u('are', 'Are', 'a', 100), u('cent', 'Cent (1/100 acre)', 'cent', 40.468564224), u('gunta', 'Guntha', 'guntha', 101.17141056)] },
  { id: 'volume', name: 'Volume', from: 'l', to: 'gal-us', value: 1, units: [
    u('ml', 'Millilitre', 'mL', 1e-3), u('cl', 'Centilitre', 'cL', 1e-2), u('l', 'Litre', 'L', 1), u('m3', 'Cubic metre', 'm³', 1e3), u('cm3', 'Cubic centimetre', 'cm³', 1e-3),
    u('in3', 'Cubic inch', 'in³', 0.016387064), u('ft3', 'Cubic foot', 'ft³', 28.316846592),
    u('tsp-us', 'US teaspoon', 'tsp', 0.00492892159375), u('tbsp-us', 'US tablespoon', 'tbsp', 0.01478676478125), u('floz-us', 'US fluid ounce', 'fl oz', 0.0295735295625), u('cup-us', 'US cup', 'cup', 0.2365882365),
    u('pt-us', 'US pint', 'pt', 0.473176473), u('qt-us', 'US quart', 'qt', 0.946352946), u('gal-us', 'US gallon', 'gal', 3.785411784),
    u('floz-uk', 'UK fluid ounce', 'fl oz', 0.0284130625), u('pt-uk', 'UK pint', 'pt', 0.56826125), u('gal-uk', 'UK gallon', 'gal', 4.54609), u('cup-metric', 'Metric cup', 'cup', 0.25), u('yd3', 'Cubic yard', 'yd³', 764.554857984), u('bbl', 'Oil barrel', 'bbl', 158.987294928)] },
  { id: 'temperature', name: 'Temperature', from: 'c', to: 'f', value: 25, units: [
    u('c', 'Celsius', '°C', 1, 273.15), u('f', 'Fahrenheit', '°F', 5 / 9, 459.67 * 5 / 9), u('k', 'Kelvin', 'K', 1, 0), u('r', 'Rankine', '°R', 5 / 9, 0), u('re', 'Réaumur', '°Ré', 1.25, 273.15)] },
  { id: 'speed', name: 'Speed', from: 'kmh', to: 'mph', value: 100, units: [
    u('ms', 'Metres per second', 'm/s', 1), u('kmh', 'Kilometres per hour', 'km/h', 1 / 3.6), u('mph', 'Miles per hour', 'mph', 0.44704), u('fts', 'Feet per second', 'ft/s', 0.3048), u('kn', 'Knot', 'kn', 1852 / 3600),
    u('mach', 'Mach (sea level, 15 °C)', 'Ma', 340.29), u('c', 'Speed of light', 'c', 299792458)] },
  { id: 'data', name: 'Data size', from: 'gb', to: 'gib', value: 1, units: [
    u('bit', 'Bit', 'bit', 1 / 8), u('byte', 'Byte', 'B', 1),
    u('kb', 'Kilobyte (1000)', 'kB', 1e3), u('mb', 'Megabyte', 'MB', 1e6), u('gb', 'Gigabyte', 'GB', 1e9), u('tb', 'Terabyte', 'TB', 1e12), u('pb', 'Petabyte', 'PB', 1e15),
    u('kib', 'Kibibyte (1024)', 'KiB', 1024), u('mib', 'Mebibyte', 'MiB', 1024 ** 2), u('gib', 'Gibibyte', 'GiB', 1024 ** 3), u('tib', 'Tebibyte', 'TiB', 1024 ** 4), u('pib', 'Pebibyte', 'PiB', 1024 ** 5),
    u('kbit', 'Kilobit', 'kbit', 125), u('mbit', 'Megabit', 'Mbit', 125e3), u('gbit', 'Gigabit', 'Gbit', 125e6)] },
  { id: 'time', name: 'Time', from: 'h', to: 'min', value: 1, units: [
    u('ms', 'Millisecond', 'ms', 1e-3), u('s', 'Second', 's', 1), u('min', 'Minute', 'min', 60), u('h', 'Hour', 'h', 3600), u('d', 'Day', 'd', 86400), u('wk', 'Week', 'wk', 604800),
    u('mo', 'Month (average)', 'mo', 2629746), u('yr', 'Year (365.2425 days)', 'yr', 31556952), u('us', 'Microsecond', 'µs', 1e-6), u('ns', 'Nanosecond', 'ns', 1e-9), u('fortnight', 'Fortnight', 'fn', 1209600), u('decade', 'Decade', 'dec', 315569520), u('century', 'Century', 'c', 3155695200)] },
  { id: 'pressure', name: 'Pressure', from: 'bar', to: 'psi', value: 1, units: [
    u('pa', 'Pascal', 'Pa', 1), u('kpa', 'Kilopascal', 'kPa', 1e3), u('bar', 'Bar', 'bar', 1e5), u('atm', 'Atmosphere', 'atm', 101325), u('psi', 'Pound per square inch', 'psi', 6894.757293168), u('mmhg', 'Millimetre of mercury', 'mmHg', 133.322387415), u('inhg', 'Inch of mercury', 'inHg', 3386.389), u('hpa', 'Hectopascal (millibar)', 'hPa', 100), u('mpa', 'Megapascal', 'MPa', 1e6), u('torr', 'Torr', 'Torr', 101325 / 760), u('kgcm2', 'Kilogram-force per cm²', 'kgf/cm²', 98066.5), u('mh2o', 'Metre of water', 'mH₂O', 9806.65)] },
  { id: 'energy', name: 'Energy', from: 'kwh', to: 'kj', value: 1, units: [
    u('j', 'Joule', 'J', 1), u('kj', 'Kilojoule', 'kJ', 1e3), u('cal', 'Calorie', 'cal', 4.184), u('kcal', 'Kilocalorie (food calorie)', 'kcal', 4184), u('wh', 'Watt hour', 'Wh', 3600), u('kwh', 'Kilowatt hour', 'kWh', 3.6e6), u('btu', 'British thermal unit', 'BTU', 1055.05585262), u('ev', 'Electronvolt', 'eV', 1.602176634e-19), u('mj', 'Megajoule', 'MJ', 1e6), u('ftlb', 'Foot-pound', 'ft⋅lbf', 1.3558179483314004), u('therm', 'Therm (US)', 'thm', 105480400), u('toe', 'Tonne of oil equivalent', 'toe', 41.868e9), u('tnt', 'Ton of TNT', 'tTNT', 4.184e9)] },
  { id: 'power', name: 'Power', from: 'kw', to: 'hp', value: 1, units: [
    u('w', 'Watt', 'W', 1), u('kw', 'Kilowatt', 'kW', 1e3), u('mw', 'Megawatt', 'MW', 1e6), u('hp', 'Horsepower (mechanical)', 'hp', 745.6998715822702), u('ps', 'Horsepower (metric)', 'PS', 735.49875), u('btuh', 'BTU per hour', 'BTU/h', 0.29307107), u('gw', 'Gigawatt', 'GW', 1e9), u('mwatt', 'Milliwatt', 'mW', 1e-3), u('tr', 'Ton of refrigeration', 'TR', 3516.8528420667), u('kcalh', 'Kilocalorie per hour', 'kcal/h', 4184 / 3600)] },
  { id: 'angle', name: 'Angle', from: 'deg', to: 'rad', value: 180, units: [
    u('deg', 'Degree', '°', Math.PI / 180), u('rad', 'Radian', 'rad', 1), u('grad', 'Gradian', 'gon', Math.PI / 200), u('turn', 'Turn', 'turn', 2 * Math.PI), u('arcmin', 'Arcminute', '′', Math.PI / 10800), u('arcsec', 'Arcsecond', '″', Math.PI / 648000), u('mrad', 'Milliradian', 'mrad', 1e-3)] },
  // Base: litres per 100 km. Distance-per-volume units are reciprocal.
  { id: 'fuel', name: 'Fuel economy', from: 'l100', to: 'mpg-us', value: 6.5, units: [
    u('l100', 'Litres per 100 km', 'L/100 km', 1), inv('kml', 'Kilometres per litre', 'km/L', 100), inv('mpg-us', 'Miles per US gallon', 'mpg (US)', (100 * GAL) / 1.609344), inv('mpg-uk', 'Miles per UK gallon', 'mpg (UK)', (100 * UKGAL) / 1.609344),
    u('gal100mi-us', 'US gallons per 100 miles', 'gal/100 mi', (GAL / 1.609344)), inv('mil', 'Miles per litre', 'mi/L', 100 / 1.609344)] },
  { id: 'frequency', name: 'Frequency', from: 'hz', to: 'rpm', value: 50, units: [
    u('mhz-milli', 'Millihertz', 'mHz', 1e-3), u('hz', 'Hertz', 'Hz', 1), u('khz', 'Kilohertz', 'kHz', 1e3), u('mhz', 'Megahertz', 'MHz', 1e6), u('ghz', 'Gigahertz', 'GHz', 1e9), u('thz', 'Terahertz', 'THz', 1e12),
    u('rpm', 'Revolutions per minute', 'rpm', 1 / 60), u('bpm', 'Beats per minute', 'bpm', 1 / 60), u('rads', 'Radians per second', 'rad/s', 1 / (2 * Math.PI)), u('degs', 'Degrees per second', '°/s', 1 / 360),
    inv('period-s', 'Period in seconds', 's', 1), inv('period-ms', 'Period in milliseconds', 'ms', 1e3)] },
  { id: 'force', name: 'Force', from: 'n', to: 'lbf', value: 100, units: [
    u('n', 'Newton', 'N', 1), u('kn', 'Kilonewton', 'kN', 1e3), u('mn', 'Meganewton', 'MN', 1e6), u('dyn', 'Dyne', 'dyn', 1e-5), u('kgf', 'Kilogram-force', 'kgf', G), u('gf', 'Gram-force', 'gf', G / 1000),
    u('lbf', 'Pound-force', 'lbf', LB * G), u('ozf', 'Ounce-force', 'ozf', (LB * G) / 16), u('pdl', 'Poundal', 'pdl', LB * FT), u('kip', 'Kip (1000 lbf)', 'kip', 1000 * LB * G), u('tf', 'Tonne-force', 'tf', 1000 * G)] },
  { id: 'torque', name: 'Torque', from: 'nm', to: 'lbft', value: 100, units: [
    u('nm', 'Newton metre', 'N⋅m', 1), u('ncm', 'Newton centimetre', 'N⋅cm', 0.01), u('knm', 'Kilonewton metre', 'kN⋅m', 1e3), u('kgfm', 'Kilogram-force metre', 'kgf⋅m', G), u('kgfcm', 'Kilogram-force centimetre', 'kgf⋅cm', G / 100),
    u('lbft', 'Pound-foot', 'lbf⋅ft', LB * G * FT), u('lbin', 'Pound-inch', 'lbf⋅in', LB * G * IN), u('ozin', 'Ounce-inch', 'ozf⋅in', (LB * G * IN) / 16)] },
  { id: 'density', name: 'Density', from: 'gcm3', to: 'kgm3', value: 1, units: [
    u('kgm3', 'Kilogram per cubic metre', 'kg/m³', 1), u('gcm3', 'Gram per cubic centimetre', 'g/cm³', 1000), u('gml', 'Gram per millilitre', 'g/mL', 1000), u('kgl', 'Kilogram per litre', 'kg/L', 1000), u('gl', 'Gram per litre', 'g/L', 1),
    u('mgl', 'Milligram per litre', 'mg/L', 1e-3), u('lbft3', 'Pound per cubic foot', 'lb/ft³', LB / FT ** 3), u('lbin3', 'Pound per cubic inch', 'lb/in³', LB / IN ** 3), u('lbgal', 'Pound per US gallon', 'lb/gal', LB / (GAL / 1000)), u('ozin3', 'Ounce per cubic inch', 'oz/in³', LB / 16 / IN ** 3)] },
  // Base: litres per second.
  { id: 'flow', name: 'Flow rate', from: 'lmin', to: 'gpm', value: 10, units: [
    u('ls', 'Litres per second', 'L/s', 1), u('lmin', 'Litres per minute', 'L/min', 1 / 60), u('lh', 'Litres per hour', 'L/h', 1 / 3600), u('mls', 'Millilitres per second', 'mL/s', 1e-3), u('mlmin', 'Millilitres per minute', 'mL/min', 1e-3 / 60),
    u('m3s', 'Cubic metres per second', 'm³/s', 1000), u('m3h', 'Cubic metres per hour', 'm³/h', 1000 / 3600), u('m3d', 'Cubic metres per day', 'm³/d', 1000 / 86400),
    u('gpm', 'US gallons per minute', 'gal/min', GAL / 60), u('gph', 'US gallons per hour', 'gal/h', GAL / 3600), u('gpm-uk', 'UK gallons per minute', 'gal/min', UKGAL / 60), u('cfs', 'Cubic feet per second', 'ft³/s', 28.316846592), u('cfm', 'Cubic feet per minute', 'ft³/min', 28.316846592 / 60), u('bpd', 'Oil barrels per day', 'bbl/d', 158.987294928 / 86400)] },
  { id: 'illuminance', name: 'Light (illuminance and luminance)', from: 'lux', to: 'fc', value: 500, units: [
    u('lux', 'Lux', 'lx', 1), u('klux', 'Kilolux', 'klx', 1e3), u('fc', 'Foot-candle', 'fc', 1 / FT ** 2), u('phot', 'Phot', 'ph', 1e4), u('nox', 'Nox', 'nx', 1e-3), u('lmm2', 'Lumen per square metre', 'lm/m²', 1), u('lmcm2', 'Lumen per square centimetre', 'lm/cm²', 1e4), u('lmft2', 'Lumen per square foot', 'lm/ft²', 1 / FT ** 2)] },
  // Base: bits per second.
  { id: 'datarate', name: 'Data rate', from: 'mbps', to: 'mbs', value: 100, units: [
    u('bps', 'Bits per second', 'bit/s', 1), u('kbps', 'Kilobits per second', 'kbit/s', 1e3), u('mbps', 'Megabits per second', 'Mbit/s', 1e6), u('gbps', 'Gigabits per second', 'Gbit/s', 1e9), u('tbps', 'Terabits per second', 'Tbit/s', 1e12),
    u('bs', 'Bytes per second', 'B/s', 8), u('kbs', 'Kilobytes per second', 'kB/s', 8e3), u('mbs', 'Megabytes per second', 'MB/s', 8e6), u('gbs', 'Gigabytes per second', 'GB/s', 8e9),
    u('kibs', 'Kibibytes per second', 'KiB/s', 8 * 1024), u('mibs', 'Mebibytes per second', 'MiB/s', 8 * 1024 ** 2), u('gibs', 'Gibibytes per second', 'GiB/s', 8 * 1024 ** 3),
    u('gbh', 'Gigabytes per hour', 'GB/h', 8e9 / 3600), u('gbd', 'Gigabytes per day', 'GB/day', 8e9 / 86400), u('tbmo', 'Terabytes per 30-day month', 'TB/mo', 8e12 / 2592000)] },
  // Base: millilitres. Kitchen measures differ by country, so each is named.
  { id: 'cooking', name: 'Cooking measures', from: 'cup-us', to: 'ml', value: 1, units: [
    u('ml', 'Millilitre', 'mL', 1), u('l', 'Litre', 'L', 1000), u('drop', 'Drop (metric, 0.05 mL)', 'drop', 0.05), u('pinch', 'Pinch (1/16 US tsp)', 'pinch', 4.92892159375 / 16), u('dash', 'Dash (1/8 US tsp)', 'dash', 4.92892159375 / 8),
    u('tsp-us', 'US teaspoon', 'tsp', 4.92892159375), u('tbsp-us', 'US tablespoon', 'tbsp', 14.78676478125), u('floz-us', 'US fluid ounce', 'fl oz', 29.5735295625), u('cup-us', 'US cup', 'cup', 236.5882365), u('cup-legal', 'US legal cup (nutrition labels)', 'cup', 240),
    u('pt-us', 'US pint', 'pt', 473.176473), u('qt-us', 'US quart', 'qt', 946.352946), u('gal-us', 'US gallon', 'gal', 3785.411784), u('stick', 'Stick of butter (US, by volume)', 'stick', 118.29411825),
    u('tsp-metric', 'Metric teaspoon', 'tsp', 5), u('tbsp-metric', 'Metric tablespoon', 'tbsp', 15), u('tbsp-au', 'Australian tablespoon', 'tbsp', 20), u('cup-metric', 'Metric cup', 'cup', 250),
    u('tsp-uk', 'UK teaspoon (imperial)', 'tsp', 5.919388020833333), u('tbsp-uk', 'UK tablespoon (imperial)', 'tbsp', 17.7581640625), u('floz-uk', 'UK fluid ounce', 'fl oz', 28.4130625), u('pt-uk', 'UK pint', 'pt', 568.26125), u('cup-jp', 'Japanese cup', 'cup', 200), u('go', 'Japanese gō (rice cup)', 'gō', 180.39)] },
  // Base: CSS pixels (1 in = 96 px = 72 pt), with em and rem at 16 px.
  { id: 'typography', name: 'Typography and screen', from: 'pt', to: 'px', value: 12, units: [
    u('px', 'Pixel (CSS, 96 per inch)', 'px', 1), u('pt', 'Point (1/72 in)', 'pt', 96 / 72), u('pc', 'Pica (12 pt)', 'pc', 16), u('in', 'Inch', 'in', 96), u('mm', 'Millimetre', 'mm', 96 / 25.4), u('cm', 'Centimetre', 'cm', 96 / 2.54), u('q', 'Quarter-millimetre', 'Q', 96 / 101.6),
    u('em', 'Em at 16 px', 'em', 16), u('rem', 'Rem at 16 px', 'rem', 16), u('twip', 'Twip (1/20 pt)', 'twip', 96 / 1440), u('emu', 'EMU (Office, 914400 per inch)', 'EMU', 96 / 914400), u('dp', 'Android dp (160 per inch)', 'dp', 96 / 160),
    u('didot', 'Didot point', 'dd', (96 / 25.4) * 0.375971510375), u('cicero', 'Cicero (12 Didot)', 'cc', (96 / 25.4) * 4.51165812456), u('tex-pt', 'TeX point (1/72.27 in)', 'pt', 96 / 72.27)] },
  { id: 'acceleration', name: 'Acceleration', from: 'g', to: 'ms2', value: 1, units: [
    u('ms2', 'Metres per second squared', 'm/s²', 1), u('g', 'Standard gravity', 'g', G), u('fts2', 'Feet per second squared', 'ft/s²', FT), u('gal', 'Gal (cm/s²)', 'Gal', 0.01), u('kmhs', 'km/h per second', 'km/h/s', 1 / 3.6), u('mphs', 'mph per second', 'mph/s', 0.44704)] },
  // Base: coulombs.
  { id: 'charge', name: 'Electric charge', from: 'mah', to: 'c', value: 5000, units: [
    u('c', 'Coulomb', 'C', 1), u('mc', 'Millicoulomb', 'mC', 1e-3), u('uc', 'Microcoulomb', 'µC', 1e-6), u('ah', 'Ampere hour', 'Ah', 3600), u('mah', 'Milliampere hour', 'mAh', 3.6), u('e', 'Elementary charge', 'e', 1.602176634e-19), u('faraday', 'Faraday', 'F', 96485.33212)] },
  { id: 'viscosity', name: 'Viscosity (dynamic)', from: 'cp', to: 'pas', value: 1, units: [
    u('pas', 'Pascal second', 'Pa⋅s', 1), u('mpas', 'Millipascal second', 'mPa⋅s', 1e-3), u('p', 'Poise', 'P', 0.1), u('cp', 'Centipoise', 'cP', 1e-3), u('lbfts', 'Pound per foot second', 'lb/(ft⋅s)', LB / FT)] },
  { id: 'radiation', name: 'Radiation dose', from: 'msv', to: 'mrem', value: 1, units: [
    u('sv', 'Sievert', 'Sv', 1), u('msv', 'Millisievert', 'mSv', 1e-3), u('usv', 'Microsievert', 'µSv', 1e-6), u('rem', 'Rem', 'rem', 0.01), u('mrem', 'Millirem', 'mrem', 1e-5)] },
];

export const group = (id: string) => { const g = GROUPS.find((x) => x.id === id); if (!g) throw new Error('Unknown kind of unit.'); return g; };

/** Convert a value between two units of one group. */
export function convert(value: number, groupId: string, from: string, to: string): number {
  const g = group(groupId), a = g.units.find((x) => x.id === from), b = g.units.find((x) => x.id === to);
  if (!a || !b) throw new Error('Unknown unit.');
  if (a === b) return value;
  const base = a.inv ? a.f / value : value * a.f + (a.o ?? 0);
  return b.inv ? b.f / base : (base - (b.o ?? 0)) / b.f;
}

export type Notation = 'auto' | 'fixed' | 'sci' | 'eng';
/** A converted value with a chosen count of significant digits (or decimals, for fixed notation). */
export function showValue(n: number, digits = 10, notation: Notation = 'auto'): string {
  if (!isFinite(n)) return isNaN(n) ? 'Not a number' : n > 0 ? 'Infinity' : '-Infinity';
  const d = Math.min(15, Math.max(1, Math.round(digits)));
  if (notation === 'fixed') return n.toLocaleString('en-US', { minimumFractionDigits: Math.min(d, 12), maximumFractionDigits: Math.min(d, 12) });
  if (notation === 'sci') return n === 0 ? '0' : n.toExponential(d - 1).replace(/\.?0+e/, 'e').replace('e+', 'e');
  if (notation === 'eng') {
    if (n === 0) return '0';
    const e = Math.floor(Math.log10(Math.abs(n)) / 3) * 3;
    return `${Number((n / 10 ** e).toPrecision(d))}${e ? `e${e}` : ''}`;
  }
  // Rounding to 12 digits first removes binary noise such as 0.30000000000000004.
  return sig(Number(n.toPrecision(Math.min(12, Math.max(d, 1)))), d);
}

const precisionOptions: OptionSpec[] = [
  { id: 'digits', label: 'Precision', kind: 'range', default: 10, min: 1, max: 15, step: 1, unit: 'digits', help: 'Significant digits; decimal places when the notation is fixed.' },
  { id: 'notation', label: 'Notation', kind: 'select', default: 'auto', help: 'Automatic writes ordinary numbers and switches to exponent form for very large or very small values.', choices: [{ value: 'auto', label: 'Automatic' }, { value: 'fixed', label: 'Fixed decimals' }, { value: 'sci', label: 'Scientific (1.5e6)' }, { value: 'eng', label: 'Engineering (powers of 1000)' }] },
];

function result(g: UnitGroup, value: number, from: string, to: string, opt: Record<string, any> = {}) {
  const a = g.units.find((x) => x.id === from) ?? g.units[0], b = g.units.find((x) => x.id === to) ?? g.units[1];
  if (g.id === 'temperature' && convert(value, g.id, a.id, 'k') < -1e-9) throw new Error('That is below absolute zero (-273.15 °C), which is not possible.');
  if (a.inv !== b.inv && value === 0) throw new Error('Zero cannot be converted between these two units: one is the reciprocal of the other.');
  const digits = Number(opt.digits) || 10, notation = (opt.notation ?? 'auto') as Notation;
  const show = (n: number) => showValue(n, digits, notation);
  const one = convert(1, g.id, a.id, b.id);
  const linear = !a.o && !b.o && !a.inv && !b.inv;
  const others = g.units.filter((x) => x !== a);
  return {
    kind: 'multi' as const, parts: [
      { title: 'Result', output: kv([
        { label: `${show(value)} ${a.symbol} in ${b.label.toLowerCase()}`, value: `${show(convert(value, g.id, a.id, b.id))} ${b.symbol}`,
          hint: linear ? `1 ${a.symbol} = ${showValue(one, 10)} ${b.symbol}; 1 ${b.symbol} = ${showValue(1 / one, 10)} ${a.symbol}` : formulaText(a, b) },
        ...others.map((x) => ({ label: x.label, value: `${show(convert(value, g.id, a.id, x.id))} ${x.symbol}` })),
      ]) },
      { title: 'All units (table)', output: { kind: 'table' as const, columns: ['Unit', 'Symbol', 'Value'], rows: g.units.map((x) => [x.label, x.symbol, show(convert(value, g.id, a.id, x.id))]), filename: `${g.id}-conversion.csv` } },
    ],
  };
}

/** The rule between two units that are not a plain multiple of each other. */
function formulaText(a: Unit, b: Unit): string | undefined {
  if (a.inv !== b.inv) return `${b.symbol} = ${showValue(a.inv ? a.f / b.f : b.f / a.f, 8)} / ${a.symbol}`;
  if (a.o !== undefined || b.o !== undefined) {
    const m = a.f / b.f, c = ((a.o ?? 0) - (b.o ?? 0)) / b.f;
    return `${b.symbol} = ${a.symbol}${Math.abs(m - 1) > 1e-12 ? ` x ${showValue(m, 8)}` : ''}${Math.abs(c) > 1e-9 ? ` ${c < 0 ? '-' : '+'} ${showValue(Math.abs(c), 8)}` : ''}`;
  }
  return undefined;
}

const choices = (g: UnitGroup) => g.units.map((x) => ({ value: x.id, label: `${x.label} (${x.symbol})` }));

function single(id: string, name: string, groupId: string, description: string, keywords: string[], help: HelpDoc): Mode {
  const g = group(groupId);
  return { id, name, description, keywords, help,
    options: [
      { id: 'value', label: 'Value', kind: 'number', default: g.value },
      { id: 'from', label: 'From', kind: 'select', default: g.from, choices: choices(g) },
      { id: 'to', label: 'To', kind: 'select', default: g.to, choices: choices(g) },
      ...precisionOptions,
    ],
    run: ({ opt }) => result(g, need(opt, 'value', 'a value'), opt.from, opt.to, opt) };
}

const anyOptions: OptionSpec[] = [
  { id: 'group', label: 'Kind of unit', kind: 'select', default: 'length', choices: GROUPS.map((g) => ({ value: g.id, label: g.name })) },
  { id: 'value', label: 'Value', kind: 'number', default: 1 },
  ...GROUPS.flatMap((g): OptionSpec[] => [
    { id: `from-${g.id}`, label: 'From', kind: 'select', default: g.from, choices: choices(g), showIf: (o) => o.group === g.id },
    { id: `to-${g.id}`, label: 'To', kind: 'select', default: g.to, choices: choices(g), showIf: (o) => o.group === g.id },
  ]),
  ...precisionOptions,
];

export default defineTool({
  id: 'units', name: 'Unit Converter', category: 'utilities', icon: 'Ruler',
  description: `Convert between ${GROUPS.reduce((n, g) => n + g.units.length, 0)} units in ${GROUPS.length} categories, from length, weight and temperature to fuel economy, torque, data rate, cooking measures and typography. Every unit is shown at once, with the precision you choose. Factors are the exact SI and international definitions.`,
  keywords: ['convert', 'units', 'metric', 'imperial', 'conversion'],
  modes: [
    { id: 'unit-converter', name: 'Any unit', description: `All ${GROUPS.length} categories in one place: ${GROUPS.map((g) => g.name.toLowerCase()).join(', ')}.`,
      keywords: ['pressure', 'energy', 'power', 'angle', 'time', 'fuel economy', 'mpg', 'frequency', 'rpm', 'force', 'torque', 'density', 'flow', 'lux', 'mbps', 'cooking', 'cups', 'points', 'pixels', 'acceleration', 'mah', 'viscosity', 'sievert'],
      help: {
        summary: 'Converts a value from one unit to another of the same kind, and shows it in every other unit of that kind at once. It covers everyday measures such as length, weight and temperature, and technical ones such as pressure, torque, data rate and radiation dose.',
        steps: [
          'Choose the kind of unit, for example Pressure.',
          'Enter the value and choose the units under From and To.',
          'Read the first result for that conversion; the rows below show every other unit. Open "All units (table)" to download the list as CSV.',
        ],
        example: { input: 'Kind of unit: Length. Value 1, from Metre to Foot', output: '3.280839895 ft' },
        notes: [
          'Each value is converted to a base unit and then to the target, using the exact international definitions (for example 1 inch = 25.4 mm, 1 lb = 0.45359237 kg).',
          'Units can only be converted within one kind. Cooking measures are volumes, so cups cannot be turned into grams.',
          'Some units rest on an assumption that is given in their name: a month is the average month (30.44 days), a year is 365.2425 days, em and rem are 16 px, a pixel is a CSS pixel at 96 per inch, and Mach is the speed of sound at sea level and 15 °C.',
          'Fuel economy in L/100 km and in mpg or km/L run in opposite directions, so 0 cannot be converted between them. Temperatures below absolute zero are rejected.',
          'Results are accurate to about 15 significant digits. The Precision option only changes how many are shown.',
        ],
      },
      options: anyOptions,
      run: ({ opt }) => { const g = group(opt.group); return result(g, need(opt, 'value', 'a value'), opt[`from-${g.id}`], opt[`to-${g.id}`], opt); } },
    single('length-converter', 'Length', 'length', 'Metres, feet, inches, miles and other lengths.', ['distance', 'cm to inches', 'feet to metres', 'km to miles'],
      {
        summary: 'Converts a length or distance between metric units (millimetres to kilometres), imperial and US units (inches, feet, yards, miles) and specialist ones such as nautical miles and light years.',
        steps: [
          'Enter the value and choose the unit it is in under From.',
          'Choose the unit you want under To. The first result is that conversion; the rows below show the same value in every other unit.',
          'Open "All units (table)" to copy or download the full list as CSV.',
        ],
        example: { input: 'Value 1, from Metre to Foot', output: '3.280839895 ft', note: 'The hint under the result gives the rate both ways: 1 ft = 0.3048 m.' },
        notes: [
          'Feet, yards and miles are the international ones (1 ft = 0.3048 m exactly), not the slightly different US survey units.',
          'A nautical mile is 1,852 m, longer than a land mile (1,609.344 m).',
        ],
      }),
    single('weight-converter', 'Weight', 'weight', 'Kilograms, pounds, ounces, stone and other weights.', ['mass', 'kg to lbs', 'pounds', 'ounces'],
      {
        summary: 'Converts a weight (mass) between metric units, pounds, ounces and stone, and specialist units such as carats, troy ounces, tola and grains.',
        steps: [
          'Enter the value and choose the unit it is in under From.',
          'Choose the unit you want under To. The first result is that conversion; the rows below show the same value in every other unit.',
          'Open "All units (table)" to copy or download the full list as CSV.',
        ],
        example: { input: 'Value 1, from Kilogram to Pound', output: '2.204622622 lb' },
        notes: [
          'There are three different tons: the tonne (1,000 kg), the US short ton (907.18 kg) and the UK long ton (1,016.05 kg).',
          'The ounce here is the everyday one (28.35 g). Gold and silver are weighed in troy ounces (31.10 g).',
        ],
      }),
    single('area-converter', 'Area', 'area', 'Square metres, square feet, acres, hectares and other areas.', ['square feet', 'acre', 'hectare'],
      {
        summary: 'Converts an area between square metres, square feet, acres, hectares and other units, for floor plans, land and maps.',
        steps: [
          'Enter the value and choose the unit it is in under From.',
          'Choose the unit you want under To. The first result is that conversion; the rows below show the same value in every other unit.',
          'Open "All units (table)" to copy or download the full list as CSV.',
        ],
        example: { input: 'Value 100, from Square metre to Square foot', output: '1,076.391042 ft²' },
        notes: [
          'A hectare is 10,000 m², about 2.47 acres.',
          'Cent and guntha are South Asian land measures: a cent is one hundredth of an acre and a guntha one fortieth.',
        ],
      }),
    single('volume-converter', 'Volume', 'volume', 'Litres, gallons, cups, fluid ounces and other volumes.', ['litres to gallons', 'cups', 'ml', 'cooking'],
      {
        summary: 'Converts a volume between litres, cubic units, and US and UK gallons, pints, cups and fluid ounces.',
        steps: [
          'Enter the value and choose the unit it is in under From.',
          'Choose the unit you want under To. The first result is that conversion; the rows below show the same value in every other unit.',
          'Open "All units (table)" to copy or download the full list as CSV.',
        ],
        example: { input: 'Value 1, from Litre to US gallon', output: '0.2641720524 gal' },
        notes: [
          'US and UK measures share names but not sizes: a US gallon is 3.785 L and a UK gallon 4.546 L, and their pints and fluid ounces differ too. Pick the right one.',
          'A US cup is 236.6 mL and a metric cup 250 mL. For spoons and other kitchen measures, use Any unit and choose Cooking measures.',
        ],
      }),
    single('temperature-converter', 'Temperature', 'temperature', 'Celsius, Fahrenheit, Kelvin, Rankine and Réaumur.', ['celsius to fahrenheit', 'kelvin'],
      {
        summary: 'Converts a temperature between Celsius, Fahrenheit, Kelvin, Rankine and Réaumur. For example °F = °C × 1.8 + 32, and K = °C + 273.15.',
        steps: [
          'Enter the value and choose the unit it is in under From.',
          'Choose the unit you want under To. The first result is that conversion; the rows below show the same value in every other unit.',
          'Open "All units (table)" to copy or download the full list as CSV.',
        ],
        example: { input: 'Value 25, from Celsius to Fahrenheit', output: '77 °F', note: 'The hint under the result shows the formula used.' },
        notes: [
          'This converts a reading on the scale, not a difference. A rise of 10 °C is a rise of 18 °F, not 50 °F.',
          'Values below absolute zero (−273.15 °C) are rejected.',
        ],
      }),
    single('speed-converter', 'Speed', 'speed', 'km/h, mph, m/s, knots and other speeds.', ['kmh to mph', 'knots', 'velocity'],
      {
        summary: 'Converts a speed between kilometres per hour, miles per hour, metres per second, knots and other units.',
        steps: [
          'Enter the value and choose the unit it is in under From.',
          'Choose the unit you want under To. The first result is that conversion; the rows below show the same value in every other unit.',
          'Open "All units (table)" to copy or download the full list as CSV.',
        ],
        example: { input: 'Value 100, from Kilometres per hour to Miles per hour', output: '62.13711922 mph' },
        notes: [
          'A knot is one nautical mile (1.852 km) per hour, used at sea and in aviation.',
          'Mach is fixed at the speed of sound at sea level and 15 °C (340.29 m/s). The real speed of sound falls with altitude.',
        ],
      }),
    single('bytes-converter', 'Data size', 'data', 'Bytes, kilobytes, megabytes and gigabytes, in both 1000 and 1024 steps.', ['bytes', 'mb to gb', 'kib', 'mebibyte', 'storage', 'bits'],
      {
        summary: 'Converts a data size between bits, bytes and their multiples, in both the decimal system (1 kB = 1000 bytes) and the binary system (1 KiB = 1024 bytes). Use it to compare file sizes, disk capacities and download allowances.',
        steps: [
          'Enter the value and choose the unit it is in under From.',
          'Choose the unit you want under To. The first result is that conversion; the rows below show the same value in every other unit.',
          'Open "All units (table)" to copy or download the full list as CSV.',
        ],
        example: { input: 'Value 1, from Gigabyte to Gibibyte', output: '0.9313225746 GiB' },
        notes: [
          'Drive makers count in decimal gigabytes, while some operating systems count in binary units but still write "GB". That is why a 500 GB drive can show as about 465 GB.',
          'A byte is 8 bits. Kilobit, megabit and gigabit are decimal (1 kilobit = 1000 bits) and are mostly used for connection speeds.',
        ],
      }),
  ],
});
