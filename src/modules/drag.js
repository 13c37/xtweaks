// ── drag: photo carousels can be dragged with the mouse ──────────────────
// works with the photo viewer on or off; a plain click stays with whoever handles it, the viewer or x.
// start_carousel_drag() below is twOpenOriginalImage's code (there it is a setting of the viewer), unchanged except for
// its class name and the check for the standalone script: a fix in one goes to the other as it is. the sync marker for
// both is the one in viewer.js.
// only the new layout has these carousels; on the old one the selector finds nothing.
defineModule((() => {
  return {
    id: 'drag',
    name: 'drag photo carousels',
    hint: 'swipe a row of photos with the mouse (new layout only)',
    defaults: {},
    fields: [],
    // until 0.4.7 this was a setting of the viewer: whoever had switched it off there stays without it
    startsOff: () => GM_getValue('viewer', {}).CAROUSEL_DRAG === false,
    standalone: () => !!document.querySelector('#twOpenOriginalImage_touched:not([data-xtweaks])') && 'twOpenOriginalImage',
    start() {
      GM_addStyle('html.xt-drag-active, html.xt-drag-active * { cursor: grabbing !important; user-select: none !important; }');
      start_carousel_drag(window, document);
    },
  };

    // the standalone twOpenOriginalImage drags carousels itself. its page flag may also be our own viewer's, which marks it
    function standalone_runs() {
        return !! document.querySelector( '#twOpenOriginalImage_touched:not([data-xtweaks])' );
    } // end of standalone_runs()

    function start_carousel_drag( w, d ) {
        // new x layout: drag a multi-photo carousel with the mouse like scrolling a page (touch already swipes).
        // the carousel follows the mouse 1:1. with x's scroll snap, letting go eases straight to the photo nearest to
        // where the fling would land, in one motion that starts at the fling's speed; without snap a fling glides on,
        // slows down and stays where it stops.
        // with prefers-reduced-motion there is no glide and no easing: it snaps at once.
        // a move of DRAG_THRESHOLD px or less is a click and still opens the viewer; a real drag swallows the click.
        // a press on a gliding carousel grabs it at once (no threshold, no click), and a new fling adds to the old speed,
        // so quick repeated flicks keep it moving instead of stopping and jumping on every press.
        // delegated listeners on the document, no observer.
        const
            CAROUSEL_SCROLLER_SELECTOR = ':is([class~="group/carousel"], [class~="group/slides"]) .overflow-x-auto',
            DRAG_THRESHOLD = 6,
            VELOCITY_WINDOW = 80, // ms of mouse movement that set the fling speed
            MAX_VELOCITY = 4, // px per ms
            FRICTION = 0.92, // speed kept per 16 ms frame
            GLIDE_MS = 16 / ( 1 - FRICTION ), // how far a fling would glide: speed times this
            SETTLE_MS = 250, // shortest ease to a photo
            MAX_EASE_MS = 500; // longest ease to a photo

        let glide = null; // { scroller, velocity, frame } while a fling glides or the carousel eases to a photo
        const snapping = new WeakMap(); // scroller -> whether x snaps it to photos (read while x's own style is in place)

        function release_scroller( scroller ) {
            scroller.style.scrollSnapType = '';
            scroller.style.scrollBehavior = '';
        } // end of release_scroller()

        function stop_glide( release ) {
            const stopped = glide;

            if ( stopped ) {
                w.cancelAnimationFrame( stopped.frame );
                glide = null;
                if ( release ) {
                    release_scroller( stopped.scroller ); // x's snap takes over again
                }
            }
            return stopped;
        } // end of stop_glide()

        function snap_positions( scroller ) {
            // the scroll positions x's scroll snap can rest on, worked out from the slides' geometry,
            // so snap never has to be switched on mid-motion to find out (that painted a one-frame jump)
            const
                style = getComputedStyle( scroller ),
                rect = scroller.getBoundingClientRect(),
                left = rect.left + ( parseFloat( style.scrollPaddingLeft ) || 0 ),
                right = rect.right - ( parseFloat( style.scrollPaddingRight ) || 0 ),
                max = scroller.scrollWidth - scroller.clientWidth,
                positions = [];

            for ( const slide of scroller.querySelectorAll( ':scope > *, :scope > * > *' ) ) {
                const align = getComputedStyle( slide ).scrollSnapAlign.split( ' ' ).pop(); // the inline axis

                if ( ( ! align ) || ( align == 'none' ) ) {
                    continue;
                }
                const
                    box = slide.getBoundingClientRect(),
                    offset = ( align == 'center' ) ? ( box.left + box.right ) / 2 - ( left + right ) / 2 : ( align == 'end' ) ? box.right - right : box.left - left;

                positions.push( Math.max( 0, Math.min( max, scroller.scrollLeft + offset ) ) );
            }
            return positions;
        } // end of snap_positions()

        function ease_to( scroller, from, to, speed ) {
            // one ease out from where it is to where it rests, starting at the speed it had (px per ms), never faster
            const distance = to - from;

            if ( ( Math.abs( distance ) < 0.5 ) || w.matchMedia( '(prefers-reduced-motion: reduce)' ).matches ) {
                scroller.scrollLeft = to;
                glide = null;
                release_scroller( scroller ); // already on the photo: x's snap has nothing to move
                return;
            }
            const
                duration = ( Math.abs( speed ) < 0.05 ) ? SETTLE_MS : Math.max( SETTLE_MS, Math.min( MAX_EASE_MS, 3 * Math.abs( distance ) / Math.abs( speed ) ) ), // at rest: a short ease
                current = { scroller, velocity : 0, frame : 0 },
                start_time = performance.now(),
                step = ( time ) => {
                    const t = Math.min( 1, Math.max( 0, time - start_time ) / duration );

                    scroller.scrollLeft = from + distance * ( 1 - Math.pow( 1 - t, 3 ) ); // ease out
                    current.velocity = - 3 * distance * Math.pow( 1 - t, 2 ) / duration; // mouse direction, for a grab
                    if ( 1 <= t ) {
                        glide = null;
                        release_scroller( scroller );
                        return;
                    }
                    current.frame = w.requestAnimationFrame( step );
                };
            scroller.style.scrollSnapType = 'none';
            scroller.style.scrollBehavior = 'auto';
            glide = current;
            current.frame = w.requestAnimationFrame( step );
        } // end of ease_to()

        function glide_without_snap( scroller, velocity ) {
            // no snap: glide on and slow down. the position is kept as a float here, reading scrollLeft back
            // would round it to whole pixels and turn the end of the slowdown into a 1 px per frame crawl
            const
                max = scroller.scrollWidth - scroller.clientWidth,
                current = { scroller, velocity, frame : 0 };

            let position = scroller.scrollLeft,
                previous_time = null;

            const step = ( time ) => {
                if ( previous_time !== null ) {
                    const dt = Math.min( 50, time - previous_time );

                    position -= current.velocity * dt;
                    current.velocity *= Math.pow( FRICTION, dt / 16 );
                    if ( ( position <= 0 ) || ( max <= position ) ) {
                        position = Math.max( 0, Math.min( max, position ) );
                        current.velocity = 0; // hit an end
                    }
                    scroller.scrollLeft = position;
                }
                previous_time = time;
                if ( Math.abs( current.velocity ) < 0.02 ) {
                    glide = null;
                    release_scroller( scroller );
                    return;
                }
                current.frame = w.requestAnimationFrame( step );
            };
            glide = current;
            current.frame = w.requestAnimationFrame( step );
        } // end of glide_without_snap()

        function let_go( scroller, velocity ) {
            // velocity: px per ms in the mouse's direction, 0 when the mouse rested before it was let go
            if ( ! snapping.get( scroller ) ) {
                if ( velocity && ( ! w.matchMedia( '(prefers-reduced-motion: reduce)' ).matches ) ) {
                    glide_without_snap( scroller, velocity );
                }
                else {
                    release_scroller( scroller );
                }
                return;
            }
            // with snap: go straight to the photo nearest to where the fling would have glided to
            const
                from = scroller.scrollLeft,
                landing = from - velocity * GLIDE_MS,
                positions = snap_positions( scroller );

            if ( ! positions.length ) {
                release_scroller( scroller );
                return;
            }
            const to = positions.reduce( ( best, position ) => ( Math.abs( position - landing ) < Math.abs( best - landing ) ) ? position : best );

            ease_to( scroller, from, to, velocity );
        } // end of let_go()

        d.addEventListener( 'mousedown', function ( event ) {
            const stopped = stop_glide( false );

            if ( standalone_runs() || ( event.button != 0 ) || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey ) {
                if ( stopped ) {
                    release_scroller( stopped.scroller );
                }
                return;
            }
            const
                target = event.target,
                scroller = ( target && target.closest ) ? target.closest( CAROUSEL_SCROLLER_SELECTOR ) : null;

            if ( stopped && ( stopped.scroller !== scroller ) ) {
                release_scroller( stopped.scroller );
            }
            if ( ( ! scroller ) || ( scroller.scrollWidth <= scroller.clientWidth + 1 ) ) {
                return;
            }
            event.preventDefault(); // no native link/image drag, no text selection

            if ( ! scroller.style.scrollSnapType ) {
                snapping.set( scroller, getComputedStyle( scroller ).scrollSnapType.split( ' ' ).indexOf( 'none' ) < 0 );
            }
            const
                grabbed = ( stopped && ( stopped.scroller === scroller ) ) ? stopped : null, // pressed while it glided
                start_x = event.clientX,
                start_scroll = scroller.scrollLeft,
                samples = [ [ event.timeStamp, event.clientX ] ];

            let dragging = false;

            function begin_drag() {
                dragging = true;
                // x's scroll snap would pull the carousel back to a photo, smooth scrolling would lag behind the mouse.
                // both are off while dragging and gliding, and handed back once it rests on a photo.
                scroller.style.scrollSnapType = 'none';
                scroller.style.scrollBehavior = 'auto';
                d.documentElement.classList.add( 'xt-drag-active' );
            } // end of begin_drag()

            function on_move( event ) {
                const dx = event.clientX - start_x;

                if ( ! dragging ) {
                    if ( Math.abs( dx ) <= DRAG_THRESHOLD ) {
                        return;
                    }
                    begin_drag();
                }
                scroller.scrollLeft = start_scroll - dx;
                samples.push( [ event.timeStamp, event.clientX ] );
                while ( ( 2 < samples.length ) && ( VELOCITY_WINDOW < event.timeStamp - samples[ 0 ][ 0 ] ) ) {
                    samples.shift();
                }
            } // end of on_move()

            function on_up( event ) {
                w.removeEventListener( 'mousemove', on_move, true );
                w.removeEventListener( 'mouseup', on_up, true );

                if ( ! dragging ) {
                    if ( grabbed ) {
                        let_go( scroller, 0 ); // a click on a gliding carousel stops it there (on a photo with snap)
                    }
                    return;
                }
                d.documentElement.classList.remove( 'xt-drag-active' );

                // the click that ends a drag is not a photo click
                const swallow_click = ( event ) => {
                    event.preventDefault();
                    event.stopPropagation();
                    event.stopImmediatePropagation();
                };
                w.addEventListener( 'click', swallow_click, { capture : true, once : true } );
                setTimeout( () => w.removeEventListener( 'click', swallow_click, true ), 0 );

                // fling: the speed of the last moves, unless the mouse rested before it was let go
                const
                    first = samples[ 0 ],
                    last = samples[ samples.length - 1 ];

                let velocity = 0;

                if ( ( first !== last ) && ( event.timeStamp - last[ 0 ] <= VELOCITY_WINDOW ) ) {
                    velocity = ( last[ 1 ] - first[ 1 ] ) / Math.max( 1, last[ 0 ] - first[ 0 ] );
                    if ( grabbed && ( 0 < velocity * grabbed.velocity ) ) {
                        velocity += grabbed.velocity; // flicked again the same way: keep the speed it had
                    }
                    velocity = Math.max( -MAX_VELOCITY, Math.min( MAX_VELOCITY, velocity ) );
                }
                let_go( scroller, velocity );
            } // end of on_up()

            if ( grabbed ) {
                begin_drag();
            }
            w.addEventListener( 'mousemove', on_move, true );
            w.addEventListener( 'mouseup', on_up, true );
        }, true );

        // a wheel or trackpad scroll takes over from a glide
        d.addEventListener( 'wheel', () => {
            stop_glide( true );
        }, { capture : true, passive : true } );
    } // end of start_carousel_drag()
})());
