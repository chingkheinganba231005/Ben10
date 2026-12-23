# run a script of this folder inside Blender as if it were started with "python script.py args": blender -b -P inblender.py -- script.py args
import sys, runpy
a = sys.argv[sys.argv.index('--') + 1:]; sys.argv = a; runpy.run_path(a[0], run_name='__main__')
