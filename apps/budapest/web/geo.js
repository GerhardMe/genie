// Hand-traced geography of central Budapest, [lat, lon]. Approximate, for orientation.
export const RIVER = [
  [47.5400, 19.0490], [47.5330, 19.0505], [47.5250, 19.0490], [47.5180, 19.0475], [47.5130, 19.0455],
  [47.5070, 19.0430], [47.5020, 19.0425], [47.4990, 19.0432], [47.4950, 19.0455], [47.4905, 19.0495],
  [47.4870, 19.0535], [47.4835, 19.0590], [47.4790, 19.0635], [47.4740, 19.0680], [47.4690, 19.0730],
  [47.4630, 19.0790],
];
export const ISLAND = [ // Margaret Island
  [47.5138, 19.0462], [47.5175, 19.0455], [47.5240, 19.0462], [47.5310, 19.0480], [47.5360, 19.0500],
  [47.5375, 19.0515], [47.5345, 19.0530], [47.5280, 19.0525], [47.5210, 19.0512], [47.5160, 19.0495],
];
export const PARKS = [
  { name: 'City Park', pts: [[47.5135, 19.0785], [47.5190, 19.0778], [47.5225, 19.0860], [47.5175, 19.0920], [47.5118, 19.0850]] },
  { name: 'Gellért Hill', pts: [[47.4905, 19.0455], [47.4880, 19.0400], [47.4835, 19.0405], [47.4810, 19.0450], [47.4830, 19.0500], [47.4870, 19.0505]] },
  { name: 'Castle Hill', pts: [[47.4945, 19.0400], [47.4960, 19.0375], [47.5010, 19.0330], [47.5055, 19.0315], [47.5065, 19.0335], [47.5025, 19.0365], [47.4985, 19.0405]] },
];
export const BRIDGES = [
  { name: 'Margaret Br.', a: [47.5143, 19.0395], b: [47.5118, 19.0510] },
  { name: 'Chain Br.', a: [47.4993, 19.0395], b: [47.4985, 19.0472] },
  { name: 'Elisabeth Br.', a: [47.4890, 19.0458], b: [47.4920, 19.0532] },
  { name: 'Liberty Br.', a: [47.4842, 19.0546], b: [47.4866, 19.0590] },
  { name: 'Petőfi Br.', a: [47.4760, 19.0612], b: [47.4800, 19.0680] },
  { name: 'Rákóczi Br.', a: [47.4650, 19.0705], b: [47.4695, 19.0785] },
];
// Main streets drawn as faint lines for orientation
export const STREETS = [
  { name: 'Andrássy út', pts: [[47.5007, 19.0547], [47.5056, 19.0636], [47.5108, 19.0704], [47.5148, 19.0775]] },
  { name: 'Nagykörút', pts: [[47.5118, 19.0510], [47.5105, 19.0565], [47.5056, 19.0636], [47.4963, 19.0705], [47.4860, 19.0727], [47.4800, 19.0680]] },
  { name: 'Kiskörút', pts: [[47.4975, 19.0544], [47.4935, 19.0600], [47.4895, 19.0620], [47.4866, 19.0590]] },
  { name: 'Rákóczi út', pts: [[47.4935, 19.0600], [47.4963, 19.0705], [47.5003, 19.0838]] },
  { name: 'Váci utca', pts: [[47.4969, 19.0505], [47.4930, 19.0530], [47.4872, 19.0575]] },
];
// Stations: shared by lines
const S = {
  szell: ['Széll Kálmán tér', 47.5075, 19.0250], batthyany: ['Batthyány tér', 47.5069, 19.0391],
  kossuth: ['Kossuth tér', 47.5076, 19.0470], deak: ['Deák tér', 47.4975, 19.0544], astoria: ['Astoria', 47.4935, 19.0600],
  blaha: ['Blaha Lujza tér', 47.4963, 19.0705], keleti: ['Keleti', 47.5003, 19.0838],
  vorosmarty: ['Vörösmarty tér', 47.4970, 19.0507], bajcsy: ['Bajcsy-Zs. út', 47.5007, 19.0547], opera: ['Opera', 47.5027, 19.0584],
  oktogon: ['Oktogon', 47.5056, 19.0636], vutca: ['Vörösmarty u.', 47.5080, 19.0670], kodaly: ['Kodály körönd', 47.5108, 19.0704],
  bajza: ['Bajza u.', 47.5130, 19.0738], hosok: ['Hősök tere', 47.5148, 19.0775], fFurdo: ['Széchenyi fürdő', 47.5188, 19.0819],
  lehel: ['Lehel tér', 47.5172, 19.0622], nyugati: ['Nyugati', 47.5105, 19.0560], arany: ['Arany János u.', 47.5045, 19.0540],
  ferenciek: ['Ferenciek tere', 47.4930, 19.0555], kalvin: ['Kálvin tér', 47.4895, 19.0620], corvin: ['Corvin-negyed', 47.4860, 19.0727],
  rakoczi: ['Rákóczi tér', 47.4922, 19.0747], fovam: ['Fővám tér', 47.4868, 19.0587], gellert: ['Szent Gellért tér', 47.4840, 19.0536],
  moricz: ['Móricz Zs. körtér', 47.4778, 19.0468], ujbuda: ['Újbuda-központ', 47.4745, 19.0478],
};
const st = k => ({ key: k, name: S[k][0], at: [S[k][1], S[k][2]] });
export const LINES = [
  { id: 'M1', kind: 'metro', color: '#f2c300', text: '#222', name: 'M1 (yellow): the 1896 line under Andrássy út',
    stops: ['vorosmarty', 'deak', 'bajcsy', 'opera', 'oktogon', 'vutca', 'kodaly', 'bajza', 'hosok', 'fFurdo'].map(st) },
  { id: 'M2', kind: 'metro', color: '#e2231a', text: '#fff', name: 'M2 (red): Buda to Keleti station',
    stops: ['szell', 'batthyany', 'kossuth', 'deak', 'astoria', 'blaha', 'keleti'].map(st) },
  { id: 'M3', kind: 'metro', color: '#1f5fae', text: '#fff', name: 'M3 (blue): north–south through Pest',
    stops: ['lehel', 'nyugati', 'arany', 'deak', 'ferenciek', 'kalvin', 'corvin'].map(st) },
  { id: 'M4', kind: 'metro', color: '#3fa535', text: '#fff', name: 'M4 (green): Keleti to Buda, under the Liberty area',
    stops: ['keleti', 'rakoczi', 'kalvin', 'fovam', 'gellert', 'moricz', 'ujbuda'].map(st) },
  { id: '2', kind: 'tram', color: '#f08c00', text: '#fff', name: 'Tram 2: the Danube view, Parliament to Müpa',
    path: [[47.5130, 19.0505], [47.5072, 19.0455], [47.5030, 19.0448], [47.4990, 19.0465], [47.4960, 19.0490], [47.4925, 19.0512], [47.4895, 19.0545], [47.4866, 19.0582], [47.4830, 19.0630], [47.4785, 19.0670], [47.4735, 19.0710], [47.4690, 19.0735]],
    stops: [{ name: 'Jászai Mari tér', at: [47.5130, 19.0505] }, { name: 'Kossuth tér', at: [47.5072, 19.0455] }, { name: 'Széchenyi tér', at: [47.4990, 19.0465] }, { name: 'Vigadó tér', at: [47.4960, 19.0490] }, { name: 'Március 15. tér', at: [47.4925, 19.0512] }, { name: 'Fővám tér', at: [47.4866, 19.0582] }, { name: 'Zsil u.', at: [47.4830, 19.0630] }, { name: 'Müpa', at: [47.4690, 19.0735] }] },
  { id: '4/6', kind: 'tram', color: '#f08c00', text: '#fff', name: 'Trams 4 and 6: round the Grand Boulevard, day and night',
    path: [[47.5075, 19.0250], [47.5100, 19.0330], [47.5143, 19.0395], [47.5118, 19.0510], [47.5105, 19.0565], [47.5056, 19.0636], [47.5025, 19.0670], [47.4963, 19.0705], [47.4905, 19.0718], [47.4860, 19.0727], [47.4825, 19.0700], [47.4800, 19.0680], [47.4760, 19.0612], [47.4770, 19.0540], [47.4778, 19.0468]],
    stops: [{ name: 'Széll Kálmán tér', at: [47.5075, 19.0250] }, { name: 'Margit híd', at: [47.5143, 19.0395] }, { name: 'Jászai Mari tér', at: [47.5118, 19.0510] }, { name: 'Nyugati', at: [47.5105, 19.0565] }, { name: 'Oktogon', at: [47.5056, 19.0636] }, { name: 'Király u.', at: [47.5025, 19.0670] }, { name: 'Blaha Lujza tér', at: [47.4963, 19.0705] }, { name: 'Corvin-negyed', at: [47.4860, 19.0727] }, { name: 'Boráros tér', at: [47.4800, 19.0680] }, { name: 'Petőfi híd, Buda', at: [47.4760, 19.0612] }, { name: 'Móricz Zs. körtér', at: [47.4778, 19.0468] }] },
  { id: 'Sikló', kind: 'funicular', color: '#8a6d3b', text: '#fff', name: 'Sikló funicular: Chain Bridge up to the Castle',
    path: [[47.4985, 19.0398], [47.4975, 19.0386]], stops: [{ name: 'Clark Ádám tér', at: [47.4985, 19.0398] }, { name: 'Castle (Szent György tér)', at: [47.4975, 19.0386] }] },
];
export const LABELS = [
  { t: 'BUDA', at: [47.4990, 19.0300], big: true }, { t: 'PEST', at: [47.5000, 19.0720], big: true },
  { t: 'Danube', at: [47.5040, 19.0428], river: true },
];
