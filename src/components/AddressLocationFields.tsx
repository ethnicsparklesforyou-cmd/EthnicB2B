import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Modal, Pressable, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../context/ThemeContext';
import { AppIcon } from './common';
import { Input } from './common/Input';
import { fetchCountries, fetchStatesByCountry, lookupPostalCode } from '../services/address';

/**
 * PIN / postal code first → country, state and city are filled in automatically (any country).
 * Country and state stay editable; when a code exists in several countries the others are offered.
 */

export type AddressLocation = {
  postal_code: string;
  countryCode: string;
  countryName: string;
  stateId: number | null;
  stateName: string;
  cityName: string;
};

export const EMPTY_LOCATION: AddressLocation = {
  postal_code: '',
  countryCode: '',
  countryName: '',
  stateId: null,
  stateName: '',
  cityName: '',
};

type Match = { countryCode: string; countryName: string; stateId: number | null; stateName: string; city: string };
type Option = { key: string; label: string; id?: number | null };

const unwrap = (res: any) => res?.data?.data ?? res?.data ?? res?.result ?? res;

const normalizePostal = (v: string) => String(v || '').trim().toUpperCase().replace(/\s+/g, ' ');
const isPlausiblePostal = (v: string) => /^[A-Z0-9](?:[A-Z0-9 -]{0,10}[A-Z0-9])?$/.test(normalizePostal(v));

/** Location part of a saved address (as returned by addresses/fetch). */
export function locationFromAddress(a: any): AddressLocation {
  const code = String(a?.countryCode || '').toUpperCase();
  return {
    postal_code: String(a?.postal_code ?? '').trim(),
    countryCode: code || 'IN',
    countryName: a?.countryName || (code && code !== 'IN' ? code : 'India'),
    stateId: a?.stateId ? Number(a.stateId) : null,
    stateName: a?.stateName || '',
    cityName: a?.cityName || '',
  };
}

export const isInternationalAddress = (a: any) => {
  const code = String(a?.countryCode || '').toUpperCase();
  return Boolean(a?.isInternational) || (!!code && code !== 'IN');
};

/** "City, State, PIN" (+ ", Country" outside India) for address cards. */
export function formatAddressLocation(a: any) {
  const parts = [a?.cityName, a?.stateName, a?.postal_code].filter(Boolean);
  if (isInternationalAddress(a) && a?.countryName) parts.push(a.countryName);
  return parts.join(', ');
}

export function validateLocation(v: AddressLocation): Record<string, string> {
  const errs: Record<string, string> = {};
  const code = normalizePostal(v.postal_code);
  if (!code) errs.postal_code = 'PIN / Postal code is required';
  else if (v.countryCode === 'IN' && !/^\d{6}$/.test(code)) errs.postal_code = 'Enter a valid 6-digit PIN';
  else if (!isPlausiblePostal(code)) errs.postal_code = 'Enter a valid postal code';
  if (!v.countryCode) errs.countryCode = 'Select your country';
  if (v.countryCode === 'IN' && !v.stateName.trim()) errs.stateName = 'Select your state';
  if (!v.cityName.trim()) errs.cityName = 'City is required';
  return errs;
}

/** Fields to send to addresses/add and addresses/update. */
export function locationPayload(v: AddressLocation) {
  return {
    postal_code: normalizePostal(v.postal_code),
    countryCode: v.countryCode,
    stateId: v.stateId,
    stateName: v.stateName.trim(),
    cityName: v.cityName.trim(),
  };
}

// Countries rarely change — load once per app session
let countriesCache: Option[] | null = null;
async function loadCountries(): Promise<Option[]> {
  if (countriesCache) return countriesCache;
  const res = await fetchCountries();
  const list = unwrap(res);
  if (!Array.isArray(list) || !list.length) return [];
  countriesCache = list.map((c: any) => ({ key: String(c.code), label: String(c.name), id: c.id ?? null }));
  return countriesCache;
}

type Props = {
  value: AddressLocation;
  onChange: (patch: Partial<AddressLocation>) => void;
  errors?: Record<string, string>;
};

export function AddressLocationFields({ value, onChange, errors = {} }: Props) {
  const { theme } = useTheme();
  const { colors, fontFamily, fontSize, radius } = theme;

  const [countries, setCountries] = useState<Option[]>(countriesCache || []);
  const [states, setStates] = useState<Option[]>([]);
  const [looking, setLooking] = useState(false);
  const [matches, setMatches] = useState<Match[]>([]);
  const [notFound, setNotFound] = useState(false);
  const [picker, setPicker] = useState<'country' | 'state' | null>(null);

  const valueRef = useRef(value);
  valueRef.current = value;
  const lastAutoCity = useRef('');
  const userPickedCountry = useRef(false);
  const lookupSeq = useRef(0);
  // Editing a saved address: don't overwrite it until the code is changed
  const initialPostal = useRef(value.countryCode ? normalizePostal(value.postal_code) : null);

  useEffect(() => {
    loadCountries().then(setCountries).catch(() => {});
  }, []);

  // State list only for India (complete on record). Other countries' lists are partial, so
  // their state is free text (filled in by the postal code lookup).
  useEffect(() => {
    if (value.countryCode !== 'IN') {
      setStates([]);
      return;
    }
    let alive = true;
    fetchStatesByCountry(value.countryCode)
      .then(res => {
        const list = unwrap(res);
        if (alive) setStates(Array.isArray(list) ? list.map((s: any) => ({ key: String(s.id), label: String(s.name), id: Number(s.id) })) : []);
      })
      .catch(() => alive && setStates([]));
    return () => {
      alive = false;
    };
  }, [value.countryCode]);

  const applyMatch = (m: Match) => {
    const cur = valueRef.current;
    const fillCity = !cur.cityName.trim() || cur.cityName === lastAutoCity.current;
    if (fillCity && m.city) lastAutoCity.current = m.city;
    onChange({
      countryCode: m.countryCode,
      countryName: m.countryName,
      stateId: m.stateId ?? null,
      stateName: m.stateName || '',
      ...(fillCity && m.city ? { cityName: m.city } : {}),
    });
  };

  const runLookup = async (code: string, countryHint?: string) => {
    const seq = ++lookupSeq.current;
    setLooking(true);
    setNotFound(false);
    try {
      const res = await lookupPostalCode(code, countryHint);
      if (seq !== lookupSeq.current) return;
      const found: Match[] = unwrap(res)?.matches || [];
      setMatches(found);
      if (found.length) {
        const keep = userPickedCountry.current ? found.find(m => m.countryCode === valueRef.current.countryCode) : null;
        applyMatch(keep || found[0]);
      } else {
        setNotFound(true);
      }
    } catch {
      if (seq === lookupSeq.current) {
        setMatches([]);
        setNotFound(true);
      }
    } finally {
      if (seq === lookupSeq.current) setLooking(false);
    }
  };

  // Look the code up shortly after the customer stops typing
  useEffect(() => {
    const code = normalizePostal(value.postal_code);
    if (initialPostal.current !== null && code === initialPostal.current) return;
    initialPostal.current = null;
    if (code.length < 3 || !isPlausiblePostal(code)) {
      lookupSeq.current += 1;
      setMatches([]);
      setNotFound(false);
      setLooking(false);
      return;
    }
    const t = setTimeout(() => {
      void runLookup(code, userPickedCountry.current ? valueRef.current.countryCode : undefined);
    }, 600);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value.postal_code]);

  const pickCountry = (opt: Option) => {
    setPicker(null);
    if (opt.key === value.countryCode) return;
    userPickedCountry.current = true;
    onChange({ countryCode: opt.key, countryName: opt.label, stateId: null, stateName: '' });
    const code = normalizePostal(value.postal_code);
    if (isPlausiblePostal(code) && code.length >= 3) {
      const m = matches.find(x => x.countryCode === opt.key);
      if (m) applyMatch(m);
      else void runLookup(code, opt.key);
    }
  };

  const pickState = (opt: Option) => {
    setPicker(null);
    onChange({ stateId: opt.id ?? null, stateName: opt.label });
  };

  const otherMatches = matches.filter(m => m.countryCode !== value.countryCode);

  const pickerField = (label: string, text: string, placeholder: string, error: string | undefined, onPress: () => void) => (
    <TouchableOpacity activeOpacity={0.8} onPress={onPress}>
      <View pointerEvents="none">
        <Input
          label={label}
          value={text}
          placeholder={placeholder}
          editable={false}
          error={error}
          rightIcon={<AppIcon name="chevron-down" size={18} color={colors.textMuted} />}
        />
      </View>
    </TouchableOpacity>
  );

  return (
    <View>
      <Input
        label="PIN / Postal Code *"
        value={value.postal_code}
        onChangeText={v => onChange({ postal_code: v.toUpperCase() })}
        placeholder="Enter PIN / postal code first"
        autoCapitalize="characters"
        autoCorrect={false}
        keyboardType={value.countryCode === 'IN' ? 'number-pad' : 'default'}
        maxLength={12}
        error={errors.postal_code}
        rightIcon={looking ? <ActivityIndicator size="small" color={colors.primary} /> : undefined}
      />

      {notFound && !looking && (
        <Text style={[styles.hint, { color: colors.warning, fontFamily: fontFamily.sansMedium, fontSize: fontSize.xs }]}>
          We couldn't find this code. Please select your country and state below.
        </Text>
      )}

      {otherMatches.length > 0 && (
        <View style={styles.matchWrap}>
          <Text style={{ color: colors.textMuted, fontFamily: fontFamily.sansMedium, fontSize: fontSize.xs }}>
            Not in {value.countryName || 'this country'}?
          </Text>
          {otherMatches.slice(0, 4).map(m => (
            <TouchableOpacity
              key={m.countryCode}
              onPress={() => {
                userPickedCountry.current = true;
                applyMatch(m);
              }}
              style={[styles.matchChip, { borderColor: colors.primary + '55', backgroundColor: colors.primary + '10', borderRadius: radius.full }]}>
              <Text style={{ color: colors.primary, fontFamily: fontFamily.sansBold, fontSize: fontSize.xs }}>{m.countryName}</Text>
            </TouchableOpacity>
          ))}
        </View>
      )}

      {pickerField('Country *', value.countryName, 'Auto-filled from PIN / postal code', errors.countryCode, () => setPicker('country'))}

      {states.length > 0 ? (
        pickerField(value.countryCode === 'IN' ? 'State *' : 'State / Province', value.stateName, 'Select state', errors.stateName, () => setPicker('state'))
      ) : (
        <Input
          label={value.countryCode === 'IN' ? 'State *' : 'State / Province / Region'}
          value={value.stateName}
          onChangeText={v => onChange({ stateName: v, stateId: null })}
          placeholder="State / Province (optional)"
          error={errors.stateName}
        />
      )}

      <Input
        label="City *"
        value={value.cityName}
        onChangeText={v => onChange({ cityName: v })}
        placeholder="City"
        error={errors.cityName}
      />

      <OptionPicker
        visible={picker !== null}
        title={picker === 'state' ? 'Select State' : 'Select Country'}
        options={picker === 'state' ? states : countries}
        selectedKey={picker === 'state' ? String(value.stateId ?? '') : value.countryCode}
        onSelect={picker === 'state' ? pickState : pickCountry}
        onClose={() => setPicker(null)}
      />
    </View>
  );
}

function OptionPicker({ visible, title, options, selectedKey, onSelect, onClose }: {
  visible: boolean;
  title: string;
  options: Option[];
  selectedKey: string;
  onSelect: (o: Option) => void;
  onClose: () => void;
}) {
  const { theme } = useTheme();
  const { colors, fontFamily, fontSize, radius } = theme;
  const insets = useSafeAreaInsets();
  const [q, setQ] = useState('');

  useEffect(() => {
    if (visible) setQ('');
  }, [visible]);

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    return s ? options.filter(o => o.label.toLowerCase().includes(s) || o.key.toLowerCase() === s) : options;
  }, [q, options]);

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.modalWrap}>
        <Pressable style={styles.backdrop} onPress={onClose} />
        <View style={[styles.sheet, { backgroundColor: colors.surface, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, paddingBottom: Math.max(insets.bottom, 12) }]}>
          <View style={styles.sheetHeader}>
            <Text style={{ color: colors.textPrimary, fontFamily: fontFamily.sansBold, fontSize: fontSize.base }}>{title}</Text>
            <TouchableOpacity onPress={onClose} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
              <AppIcon name="close" size={20} color={colors.textMuted} />
            </TouchableOpacity>
          </View>
          <View style={[styles.search, { borderColor: colors.border, backgroundColor: colors.inputBg, borderRadius: radius.md }]}>
            <AppIcon name="magnify" size={18} color={colors.textMuted} />
            <TextInput
              value={q}
              onChangeText={setQ}
              placeholder="Search"
              placeholderTextColor={colors.placeholder}
              autoCorrect={false}
              style={{ flex: 1, color: colors.textPrimary, fontFamily: fontFamily.sans, fontSize: fontSize.base, paddingVertical: 8 }}
            />
          </View>
          <FlatList
            data={filtered}
            keyExtractor={o => o.key}
            keyboardShouldPersistTaps="handled"
            initialNumToRender={20}
            renderItem={({ item }) => {
              const sel = item.key === selectedKey;
              return (
                <TouchableOpacity onPress={() => onSelect(item)} style={[styles.row, { borderBottomColor: colors.border }]}>
                  <Text style={{ flex: 1, color: sel ? colors.primary : colors.textPrimary, fontFamily: sel ? fontFamily.sansBold : fontFamily.sans, fontSize: fontSize.base }}>
                    {item.label}
                  </Text>
                  {sel && <AppIcon name="check" size={18} color={colors.primary} />}
                </TouchableOpacity>
              );
            }}
            ListEmptyComponent={
              <Text style={{ color: colors.textMuted, fontFamily: fontFamily.sans, fontSize: fontSize.sm, textAlign: 'center', paddingVertical: 24 }}>
                No results
              </Text>
            }
          />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  hint: { marginTop: -6, marginBottom: 10 },
  matchWrap: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, marginTop: -6, marginBottom: 12 },
  matchChip: { paddingHorizontal: 10, paddingVertical: 4, borderWidth: 1 },
  modalWrap: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,0.45)' },
  sheet: { maxHeight: '75%', paddingHorizontal: 16, paddingTop: 14 },
  sheetHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, paddingHorizontal: 10, marginBottom: 8 },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 13, borderBottomWidth: StyleSheet.hairlineWidth },
});
