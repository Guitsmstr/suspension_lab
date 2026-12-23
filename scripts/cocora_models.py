"""Bakes the CC0 Poly Haven sources of Cocora into web assets.

Sources: https://polyhaven.com (1k glTF models and 1k JPG textures), unpacked as
  <src>/<model>/<model>.gltf and <src>/<texture>_{diff,nor_gl}_1k.jpg

Models:   blender -b --factory-startup -P scripts/cocora_models.py -- <src> public/assets/cocora
Textures: python3 scripts/cocora_models.py <src> public/assets/cocora
"""
import sys

MODELS = {'rock_moss_set_02': 0.06, 'fern_02': 0.45}
TEXTURES = {'leafy_grass': 'grass', 'red_mud_stones': 'clay', 'rocky_trail': 'stones',
            'ganges_river_pebbles': 'pebbles', 'mossy_rock': 'rock', 'palm_tree_bark': 'bark'}
SRC, OUT = sys.argv[-2:]


def models(bpy):
    for name, ratio in MODELS.items():
        bpy.ops.wm.read_factory_settings(use_empty=True)
        bpy.ops.import_scene.gltf(filepath=f'{SRC}/{name}/{name}.gltf')
        for o in [o for o in bpy.data.objects if o.type == 'MESH']:
            bpy.context.view_layer.objects.active = o
            o.select_set(True)
            bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
            if ratio < 1:
                o.modifiers.new('d', 'DECIMATE').ratio = ratio
                bpy.ops.object.modifier_apply(modifier='d')
            # Every piece stands on the origin.
            co = [v.co for v in o.data.vertices]
            mid = [(max(c[k] for c in co) + min(c[k] for c in co)) / 2 for k in (0, 1)]
            low = min(c[2] for c in co)
            for c in co:
                c.x -= mid[0]; c.y -= mid[1]; c.z -= low
            o.location = (0, 0, 0)
        for m in bpy.data.materials:
            for n in m.node_tree.nodes if m.node_tree else []:
                if n.type == 'BSDF_PRINCIPLED':
                    for k in ('Roughness', 'Metallic'):
                        for link in list(n.inputs[k].links):
                            m.node_tree.links.remove(link)
        bpy.ops.export_scene.gltf(filepath=f'{OUT}/{name}.glb', export_format='GLB',
                                  export_image_format='WEBP', export_image_quality=80)


def textures():
    from PIL import Image
    for source, name in TEXTURES.items():
        for kind, tag in (('diff', 'c'), ('nor_gl', 'n')):
            Image.open(f'{SRC}/{source}_{kind}_1k.jpg').convert('RGB').save(f'{OUT}/{name}_{tag}.webp', quality=78, method=6)


try:
    import bpy
except ImportError:
    textures()
else:
    models(bpy)
