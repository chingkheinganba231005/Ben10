# Turn a rigged glTF (bones named after VRM humanoid bones) into a VRM 1.0 avatar with MToon materials.
# usage: python3 tovrm.py in.glb out.vrm "Display Name" [shade_mul]
import sys, json, struct
src, dst, name = sys.argv[1], sys.argv[2], sys.argv[3]
shade = float(sys.argv[4]) if len(sys.argv) > 4 else 0.62
MATOPT = json.loads(sys.argv[5]) if len(sys.argv) > 5 else {}  # {materialName: {"shade": k, "emissive": [r,g,b], "outline": w}}
data = open(src, 'rb').read()
magic, ver, total = struct.unpack_from('<III', data, 0)
assert magic == 0x46546C67
off = 12; chunks = []
while off < total:
    ln, typ = struct.unpack_from('<II', data, off); chunks.append([typ, data[off + 8: off + 8 + ln]]); off += 8 + ln
js = json.loads(chunks[0][1].decode('utf-8'))
BONES = ['hips', 'spine', 'chest', 'upperChest', 'neck', 'head'] + [s + b for s in ('left', 'right') for b in
         ('Shoulder', 'UpperArm', 'LowerArm', 'Hand', 'UpperLeg', 'LowerLeg', 'Foot', 'Toes')]
idx = {n.get('name'): i for i, n in enumerate(js['nodes'])}
OPTIONAL = {'chest', 'upperChest', 'leftShoulder', 'rightShoulder', 'leftToes', 'rightToes'}
human = {b: {'node': idx[b]} for b in BONES if b in idx}
missing = [b for b in BONES if b not in idx and b not in OPTIONAL]
assert not missing, missing
js.setdefault('extensions', {})['VRMC_vrm'] = {
    'specVersion': '1.0',
    'meta': {'name': name, 'version': '1', 'authors': ['fan game'], 'licenseUrl': 'https://vrm.dev/licenses/1.0/',
             'avatarPermission': 'onlyAuthor', 'commercialUsage': 'personalNonProfit', 'allowExcessivelyViolentUsage': False,
             'allowExcessivelySexualUsage': False, 'allowPoliticalOrReligiousUsage': False, 'allowAntisocialOrHateUsage': False,
             'creditNotation': 'required', 'allowRedistribution': False, 'modification': 'prohibited'},
    'humanoid': {'humanBones': human},
}
# toon shading: MToon on every material (base colour texture kept), soft painted shadow, thin dark outline
for m in js.get('materials', []):
    pbr = m.setdefault('pbrMetallicRoughness', {})
    pbr['metallicFactor'] = 0.0
    base = pbr.get('baseColorFactor', [1, 1, 1, 1])
    o = MATOPT.get(m.get('name'), {}); sh = o.get('shade', shade)
    for e in ('KHR_materials_unlit', 'KHR_materials_ior', 'KHR_materials_specular'): m.get('extensions', {}).pop(e, None)  # these make three.js pick a PBR material and skip MToon
    mt = {'specVersion': '1.0', 'transparentWithZWrite': False, 'renderQueueOffsetNumber': 0,
          'shadeColorFactor': [base[0] * sh, base[1] * sh * 0.94, base[2] * sh * 0.98],
          'shadingShiftFactor': -0.1, 'shadingToonyFactor': 0.82, 'giEqualizationFactor': 0.85,
          'rimLightingMixFactor': 0.6, 'parametricRimColorFactor': [0.06, 0.05, 0.05], 'parametricRimFresnelPowerFactor': 4.0,
          'outlineWidthMode': 'worldCoordinates', 'outlineWidthFactor': 0.0028, 'outlineColorFactor': [0.06, 0.04, 0.035], 'outlineLightingMixFactor': 0.7}
    if 'baseColorTexture' in pbr: mt['shadeMultiplyTexture'] = {'index': pbr['baseColorTexture']['index']}
    if 'outline' in o: mt['outlineWidthFactor'] = o['outline']
    if 'emissive' in o:
        m['emissiveFactor'] = o['emissive']
        if 'baseColorTexture' in pbr: m['emissiveTexture'] = {'index': pbr['baseColorTexture']['index']}
    m.setdefault('extensions', {})['VRMC_materials_mtoon'] = mt
    m['doubleSided'] = True
    if m.get('alphaMode') == 'BLEND': m['alphaMode'] = 'MASK'; m['alphaCutoff'] = 0.5
for k in ('extensionsUsed', 'extensionsRequired'):
    if k in js: js[k] = [e for e in js[k] if e not in ('KHR_materials_unlit', 'KHR_materials_ior', 'KHR_materials_specular')]
used = set(js.get('extensionsUsed', [])); used |= {'VRMC_vrm', 'VRMC_materials_mtoon'}; js['extensionsUsed'] = sorted(used)
j = json.dumps(js, separators=(',', ':')).encode('utf-8'); j += b' ' * ((4 - len(j) % 4) % 4)
chunks[0][1] = j
body = b''.join(struct.pack('<II', len(c), t) + c for t, c in chunks)
open(dst, 'wb').write(struct.pack('<III', 0x46546C67, 2, 12 + len(body)) + body)
print('VRM_OK', dst, len(human), 'bones', len(js.get('materials', [])), 'materials')
