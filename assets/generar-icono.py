import cairocffi as cairo, math, sys
RED=(0.784,0.063,0.180)      # #C8102E
CREAM=(0.965,0.933,0.863)    # #F6EEDC

def rr(c,x,y,w,h,r):
    c.new_sub_path(); c.arc(x+w-r,y+r,r,-math.pi/2,0); c.arc(x+w-r,y+h-r,r,0,math.pi/2); c.arc(x+r,y+h-r,r,math.pi/2,math.pi); c.arc(x+r,y+r,r,math.pi,1.5*math.pi); c.close_path()

def star(c,cx,cy,R,ri=0.40):
    c.new_sub_path()
    for i in range(10):
        a=-math.pi/2+i*math.pi/5; r=R if i%2==0 else R*ri
        (c.move_to if i==0 else c.line_to)(cx+r*math.cos(a), cy+r*math.sin(a))
    c.close_path()

def ticket(c, fg, bg, angle=-8, star_on=True, scale=1.0):
    W,H=720,400; x,y=-W/2,-H/2; sx=x+W*0.70; R=44
    c.push_group()
    c.translate(512,512); c.scale(scale,scale); c.rotate(math.radians(angle))
    rr(c,x,y,W,H,56); c.set_source_rgb(*fg); c.fill()
    c.set_operator(cairo.OPERATOR_CLEAR)
    c.arc(sx,y,R,0,2*math.pi); c.fill()
    c.arc(sx,y+H,R,0,2*math.pi); c.fill()
    n=5; seg=(H-2*R-40)/(2*n-1)
    for i in range(n):
        rr(c,sx-10,y+R+20+i*2*seg,20,seg,10); c.fill()
    c.select_font_face("FrauncesHeavy", cairo.FONT_SLANT_NORMAL, cairo.FONT_WEIGHT_NORMAL)
    c.set_font_size(290)
    xb,yb,tw,th,_,_=c.text_extents("22")
    cx=(x+sx)/2+6
    c.move_to(cx-tw/2-xb, -(yb+th/2)); c.text_path("22"); c.fill()
    if star_on: star(c,(sx+x+W)/2,0,80); c.fill()
    c.set_operator(cairo.OPERATOR_OVER)
    c.pop_group_to_source(); c.paint()

def bgshape(c,shape,col):
    if shape=='rounded': rr(c,0,0,1024,1024,230)
    elif shape=='none': return
    else: c.rectangle(0,0,1024,1024)
    c.set_source_rgb(*col); c.fill()

def render(path,size,variant='A',shape='rounded',mode='full'):
    s=cairo.ImageSurface(cairo.FORMAT_ARGB32,size,size); c=cairo.Context(s); c.scale(size/1024,size/1024)
    bg,fg = (RED,CREAM) if variant in ('A','C') else (CREAM,RED)
    sc = 1.12
    if mode=='full':
        bgshape(c,shape,bg)
        if shape=='square': sc=0.92
        if shape=='store': sc=1.08; bgshape(c,'square',bg)
    elif mode=='fg': sc=0.86
    elif mode=='bg':
        bgshape(c,'square',bg); s.write_to_png(path); return
    if mode=='fg':
        # el troquel y el número deben "perforar" con el color de fondo
        pass
    ticket(c,fg,bg,angle=(-8 if variant!='C' else 0),star_on=(variant!='C'),scale=sc)
    s.write_to_png(path)

def all_assets(root):
    render(f'{root}/public/icons/icon-512.png',512)
    render(f'{root}/public/icons/icon-192.png',192)
    render(f'{root}/public/icons/icon-maskable-512.png',512,shape='square')
    render(f'{root}/assets/icon-only.png',1024,shape='square')
    render(f'{root}/assets/icon-foreground.png',1024,mode='fg')
    render(f'{root}/assets/icon-background.png',1024,mode='bg')
    render(f'{root}/store/icon-512.png',512,shape='store')

if __name__=='__main__':
    all_assets(sys.argv[1])
