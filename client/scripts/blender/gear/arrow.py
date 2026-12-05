# The Blender source of the Ranger's arrow (#486): the part `arrow` of the gear skin (the quiver's arrows are the same shape, quiver.py).
#   ~/opt/blender-5.2.5-linux-x64/blender --background --python client/scripts/blender/gear/arrow.py
# writes client/assets-src/gear/arrow.blend and arrow.json. Frame (client/src/render3d/gear/shapes.ts): the nock (where the string and
# the fingers hold it) at the origin, the shaft along +z; on `arrow`. LENGTH is `GEAR_BUILD.arrow.length`.
import bpy, math, os
HERE = os.path.dirname(os.path.abspath(__file__))
exec(open(os.path.join(HERE, '..', 'lib.py')).read())
exec(open(os.path.join(HERE, 'common.py')).read())
LENGTH = 0.86
save('arrow', {'arrow': (arrow_shape(LENGTH), 'arrow')})
