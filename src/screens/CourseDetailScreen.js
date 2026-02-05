import React, { useState, useRef, useEffect } from "react";
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Image,
  ScrollView,
  ActivityIndicator,
  StatusBar,
  Dimensions,
  SafeAreaView,
  Alert,
  Modal,
} from "react-native";
import Icon from "react-native-vector-icons/MaterialCommunityIcons";
import { useAuth } from "../context/AuthContext";
import { useTheme } from "../context/ThemeContext";
import { useCourses } from "../context/CourseContext";
import { supabase } from "../utils/supabase";
import { LinearGradient } from "expo-linear-gradient";
import VideoPlayer from "../components/VideoPlayer";

const { width, height } = Dimensions.get("window");

export default function CourseDetailScreen({ route, navigation }) {
  const { courseId, courseData: paramCourseData } = route.params || {};
  const { user } = useAuth();
  const { colors, isDarkMode } = useTheme();
  const { courses, myCourses, isYouTubeVideo } = useCourses();

  const [course, setCourse] = useState(null);
  const [loading, setLoading] = useState(true);
  const [isEnrolled, setIsEnrolled] = useState(false);
  const [enrolling, setEnrolling] = useState(false);
  
  // Estado para videos
  const [selectedLesson, setSelectedLesson] = useState(null);
  const [videoModalVisible, setVideoModalVisible] = useState(false);
  const [videoLoading, setVideoLoading] = useState(false);

  // Encontrar el curso en los datos existentes o cargarlo
  useEffect(() => {
    loadCourse();
  }, [courseId, courses, myCourses]);

  const loadCourse = async () => {
    try {
      setLoading(true);

      let courseData = paramCourseData;

      // Si no viene en params, buscar en los cursos cargados
      if (!courseData && courseId) {
        const allCourses = [...(courses || []), ...(myCourses || [])];
        courseData = allCourses.find(c => c.id === courseId);
        
        // Si no está en cache, cargar desde Supabase
        if (!courseData) {
          console.log("📥 Cargando curso desde Supabase:", courseId);
          
          const { data, error } = await supabase
            .from("courses")
            .select(`
              *,
              admin:users(name, email),
              level:levels(name, description),
              category:categories(name, description, icon),
              course_lessons(*)
            `)
            .eq("id", courseId)
            .single();

          if (error) throw error;
          if (!data) throw new Error("Curso no encontrado");
          
          courseData = data;
        }
      }

      if (!courseData) {
        throw new Error("No se pudo cargar el curso");
      }

      // Formatear curso
      const formattedCourse = {
        id: courseData.id,
        title: courseData.title || "Sin título",
        subtitle: courseData.subtitle || "",
        description: courseData.description || "",
        price: Number.parseFloat(courseData.price) || 0,
        discount_price: Number.parseFloat(courseData.discount_price) || null,
        thumbnail_url: courseData.thumbnail_url,
        cover_url: courseData.cover_url,
        level: courseData.level?.name || courseData.level || "Principiante",
        category: courseData.category?.name || "General",
        duration_hours: courseData.duration_hours || 0,
        language: courseData.language || "Español",
        is_published: courseData.is_published || false,
        lessons: courseData.course_lessons || courseData.lessons || [],
        adminName: courseData.admin?.name || "Admin",
        adminEmail: courseData.admin?.email || "",
      };

      console.log("📚 Curso cargado:", {
        id: formattedCourse.id,
        title: formattedCourse.title,
        lessons: formattedCourse.lessons?.length || 0,
        hasThumbnail: !!formattedCourse.thumbnail_url
      });

      setCourse(formattedCourse);

      // Verificar si el usuario está inscrito
      if (user?.id) {
        try {
          const { data: enrollment, error } = await supabase
            .from("enrollments")
            .select("id")
            .eq("client_id", user.id)
            .eq("course_id", formattedCourse.id)
            .maybeSingle();

          if (!error) {
            setIsEnrolled(!!enrollment);
          }
        } catch (err) {
          console.error("Error verificando inscripción:", err);
        }
      }

    } catch (err) {
      console.error("❌ Error cargando curso:", err);
      Alert.alert(
        "Error",
        "No pudimos cargar los detalles del curso",
        [{ text: "OK", onPress: () => navigation.goBack() }]
      );
    } finally {
      setLoading(false);
    }
  };

  // Manejar inscripción
  const handleEnroll = async () => {
    if (!user) {
      Alert.alert(
        "Inicia sesión",
        "Necesitas iniciar sesión para inscribirte",
        [
          { text: "Cancelar" },
          { text: "Iniciar sesión", onPress: () => navigation.navigate("AuthScreen") }
        ]
      );
      return;
    }

    if (isEnrolled) {
      Alert.alert(
        "¡Ya estás inscrito!",
        "Puedes acceder al contenido completo del curso",
        [
          { text: "Ver curso", onPress: () => startCourse() },
          { text: "OK" }
        ]
      );
      return;
    }

    setEnrolling(true);

    try {
      // Para cursos gratis
      if (course.price === 0) {
        const { error } = await supabase.from("enrollments").insert({
          client_id: user.id,
          course_id: course.id,
          price_paid: 0,
          payment_status: "paid",
          enrolled_at: new Date().toISOString(),
        });

        if (error) throw error;

        setIsEnrolled(true);
        Alert.alert(
          "¡Inscrito exitosamente!",
          "Ahora puedes acceder al curso completo",
          [
            { 
              text: "Comenzar curso", 
              onPress: () => startCourse() 
            },
            { text: "OK" }
          ]
        );
      } else {
        // Redirigir a pantalla de pago
        navigation.navigate("Payment", {
          courseId: course.id,
          amount: course.discount_price && course.discount_price < course.price 
          ? course.discount_price 
          : course.price,
          courseTitle: course.title,
          courseThumbnail: course.thumbnail_url,
      });
      }
    } catch (err) {
      console.error("Error inscribiendo:", err);
      Alert.alert("Error", "No pudimos procesar la inscripción. Intenta de nuevo.");
    } finally {
      setEnrolling(false);
    }
  };

  // Iniciar curso
  const startCourse = () => {
    if (!course || !course.lessons || course.lessons.length === 0) {
      Alert.alert("Sin contenido", "Este curso no tiene lecciones disponibles aún.");
      return;
    }

    // Seleccionar la primera lección con video
    const firstLesson = course.lessons.find(lesson => lesson.video_url) || course.lessons[0];
    
    if (firstLesson?.video_url) {
      playVideo(firstLesson);
    } else {
      navigation.navigate("CourseLessonsScreen", {
        courseId: course.id,
        courseTitle: course.title,
        lessons: course.lessons,
      });
    }
  };

  // ✅ CORREGIDO: Reproducir video usando VideoPlayer
  const playVideo = (lesson) => {
    if (!lesson?.video_url) {
      Alert.alert("Sin video", "Esta lección no tiene video disponible.");
      return;
    }

    console.log("🎬 Reproduciendo video:", {
      lesson: lesson.title,
      url: lesson.video_url,
      type: lesson.video_source_type,
      isYouTube: isYouTubeVideo(lesson.video_url)
    });

    setSelectedLesson(lesson);
    setVideoModalVisible(true);
  };

  // ✅ CORREGIDO: Cerrar reproductor
  const closeVideoPlayer = () => {
    setVideoModalVisible(false);
    setSelectedLesson(null);
  };

  // ✅ Modal del video usando VideoPlayer
  const renderVideoModal = () => (
    <Modal
      visible={videoModalVisible}
      animationType="slide"
      presentationStyle="fullScreen"
      statusBarTranslucent
      onRequestClose={closeVideoPlayer}
    >
      <SafeAreaView style={styles.videoModalContainer}>
        <View style={styles.videoHeader}>
          <TouchableOpacity onPress={closeVideoPlayer} style={styles.closeVideoButton}>
            <Icon name="close" size={28} color="#fff" />
          </TouchableOpacity>
          <View style={styles.videoTitleContainer}>
            <Text style={styles.videoTitle} numberOfLines={2}>
              {selectedLesson?.title || "Video de lección"}
            </Text>
            <Text style={styles.videoSubtitle} numberOfLines={1}>
              {course?.title}
            </Text>
          </View>
        </View>
        
        <View style={styles.videoPlayerContainer}>
          <VideoPlayer 
            videoUrl={selectedLesson?.video_url}
            style={styles.videoPlayer}
            autoPlay={true}
            showControls={true}
          />
        </View>
        
        <ScrollView style={styles.videoDetails}>
          <Text style={[styles.lessonDetailTitle, { color: '#fff' }]}>
            {selectedLesson?.title}
          </Text>
          
          {selectedLesson?.description && (
            <Text style={[styles.lessonDetailDescription, { color: '#aaa' }]}>
              {selectedLesson.description}
            </Text>
          )}
          
          <View style={styles.videoInfo}>
            <View style={styles.infoRow}>
              <Icon name="information-outline" size={18} color="#3b82f6" />
              <Text style={[styles.infoText, { color: '#fff' }]}>
                Curso: {course?.title}
              </Text>
            </View>
            
            {selectedLesson?.duration > 0 && (
              <View style={styles.infoRow}>
                <Icon name="clock-outline" size={18} color="#3b82f6" />
                <Text style={[styles.infoText, { color: '#fff' }]}>
                  Duración: {selectedLesson.duration} minutos
                </Text>
              </View>
            )}
            
            {selectedLesson?.video_url && (
              <View style={styles.infoRow}>
                <Icon name="video" size={18} color="#3b82f6" />
                <Text style={[styles.infoText, { color: '#fff' }]}>
                  Fuente: {isYouTubeVideo(selectedLesson.video_url) ? 'YouTube' : selectedLesson?.video_source_type === 'file' ? 'Archivo subido' : 'URL externa'}
                </Text>
              </View>
            )}
          </View>
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );

  // Renderizar lecciones
  const renderLessons = () => {
    if (!course?.lessons || course.lessons.length === 0) {
      return (
        <View style={[styles.noLessons, { backgroundColor: colors.card }]}>
          <Icon name="video-off" size={40} color={colors.textSecondary} />
          <Text style={[styles.noLessonsText, { color: colors.text }]}>
            Este curso no tiene lecciones aún
          </Text>
        </View>
      );
    }

    const isPaidCourse = course.price > 0;

    return course.lessons.map((lesson, index) => {
      const isLocked = !isEnrolled && isPaidCourse && index > 0;
      
      return (
        <TouchableOpacity
          key={lesson.id || index}
          style={[styles.lessonCard, { 
            backgroundColor: colors.card,
            borderLeftWidth: 4,
            borderLeftColor: lesson.video_url ? colors.primary : colors.border,
            opacity: isLocked ? 0.6 : 1
          }]}
          onPress={() => {
            if (isLocked) {
              Alert.alert(
                "Acceso restringido",
                "Debes inscribirte al curso para acceder a esta lección",
                [
                  { text: "Cancelar" },
                  { text: "Inscribirme", onPress: handleEnroll }
                ]
              );
            } else if (lesson.video_url) {
              playVideo(lesson);
            }
          }}
          disabled={isLocked || !lesson.video_url}
        >
          <View style={styles.lessonHeader}>
            <View style={styles.lessonNumber}>
              <Text style={styles.lessonNumberText}>{index + 1}</Text>
            </View>
            
            <View style={styles.lessonInfo}>
              <Text style={[styles.lessonTitle, { color: colors.text }]}>
                {lesson.title || `Lección ${index + 1}`}
              </Text>
              
              {lesson.description && (
                <Text style={[styles.lessonDescription, { color: colors.textSecondary }]}>
                  {lesson.description}
                </Text>
              )}
              
              <View style={styles.lessonMeta}>
                {lesson.video_url ? (
                  <>
                    <Icon name="video" size={16} color={colors.primary} />
                    <Text style={[styles.lessonMetaText, { color: colors.primary }]}>
                      Video disponible
                    </Text>
                    {isYouTubeVideo(lesson.video_url) && (
                      <View style={styles.youtubeBadge}>
                        <Icon name="youtube" size={12} color="#FF0000" />
                        <Text style={styles.youtubeBadgeText}>YouTube</Text>
                      </View>
                    )}
                  </>
                ) : (
                  <>
                    <Icon name="file-document" size={16} color={colors.textSecondary} />
                    <Text style={[styles.lessonMetaText, { color: colors.textSecondary }]}>
                      Solo contenido
                    </Text>
                  </>
                )}
                
                {lesson.duration > 0 && (
                  <>
                    <Icon name="clock-outline" size={16} color={colors.textSecondary} style={styles.metaIcon} />
                    <Text style={[styles.lessonMetaText, { color: colors.textSecondary }]}>
                      {lesson.duration} min
                    </Text>
                  </>
                )}
              </View>
            </View>
            
            {isLocked ? (
              <Icon name="lock" size={30} color={colors.textSecondary} />
            ) : lesson.video_url ? (
              <Icon name="play-circle" size={30} color={colors.primary} />
            ) : null}
          </View>
        </TouchableOpacity>
      );
    });
  };

  if (loading) {
    return (
      <SafeAreaView style={[styles.safeArea, { backgroundColor: colors.background }]}>
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={[styles.loadingText, { color: colors.text }]}>
            Cargando curso...
          </Text>
        </View>
      </SafeAreaView>
    );
  }

  if (!course) {
    return (
      <SafeAreaView style={[styles.safeArea, { backgroundColor: colors.background }]}>
        <View style={styles.errorContainer}>
          <Icon name="alert-circle" size={60} color={colors.textSecondary} />
          <Text style={[styles.errorText, { color: colors.text }]}>
            Curso no encontrado
          </Text>
          <TouchableOpacity
            style={[styles.backButton, { backgroundColor: colors.primary }]}
            onPress={() => navigation.goBack()}
          >
            <Text style={styles.backButtonText}>Volver</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  const originalPrice = Number(course.price) || 0;
  const discountedPrice = Number(course.discount_price) || null;
  const hasValidDiscount = discountedPrice !== null && discountedPrice > 0 && discountedPrice < originalPrice;
  const discountPercent = hasValidDiscount 
    ? Math.round((originalPrice - discountedPrice) / originalPrice * 100) 
    : 0;

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: colors.background }]}>
      <StatusBar barStyle={isDarkMode ? "light-content" : "dark-content"} />
      
      <ScrollView showsVerticalScrollIndicator={false}>
        {/* Header con imagen */}
        <View style={styles.headerContainer}>
          <Image
            source={{ uri: course.thumbnail_url }}
            style={styles.thumbnail}
            resizeMode="cover"
          />
          
          <LinearGradient
            colors={['rgba(0,0,0,0.8)', 'transparent', 'rgba(0,0,0,0.8)']}
            style={styles.gradient}
          />
          
          <View style={styles.headerOverlay}>
            <TouchableOpacity 
              style={styles.backButtonHeader}
              onPress={() => navigation.goBack()}
            >
              <Icon name="arrow-left" size={28} color="#fff" />
            </TouchableOpacity>
            
            <View style={styles.headerContent}>
              <Text style={styles.courseTitle}>{course.title}</Text>
              {course.subtitle && (
                <Text style={styles.courseSubtitle}>{course.subtitle}</Text>
              )}
            </View>
          </View>
        </View>

        {/* Información básica */}
        <View style={[styles.infoSection, { backgroundColor: colors.card }]}>
          <View style={styles.infoGrid}>
            <View style={styles.infoItem}>
              <Icon name="layers" size={20} color={colors.primary} />
              <Text style={[styles.infoLabel, { color: colors.text }]}>
                {course.category}
              </Text>
            </View>
            
            <View style={styles.infoItem}>
              <Icon name="signal" size={20} color={colors.primary} />
              <Text style={[styles.infoLabel, { color: colors.text }]}>
                {course.level}
              </Text>
            </View>
            
            <View style={styles.infoItem}>
              <Icon name="clock-outline" size={20} color={colors.primary} />
              <Text style={[styles.infoLabel, { color: colors.text }]}>
                {course.duration_hours}h
              </Text>
            </View>
            
            <View style={styles.infoItem}>
              <Icon name="translate" size={20} color={colors.primary} />
              <Text style={[styles.infoLabel, { color: colors.text }]}>
                {course.language}
              </Text>
            </View>
          </View>
        </View>

        {/* Sección de precio e inscripción */}
        <View style={[styles.pricingSection, { backgroundColor: colors.card }]}>
          <View>
            <Text style={[styles.priceLabel, { color: colors.textSecondary }]}>
              {course.price === 0 ? 'GRATIS' : 'PRECIO'}
            </Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Text style={[styles.price, { color: colors.primary }]}>
                {hasValidDiscount ? `$${discountedPrice.toFixed(2)}` : originalPrice > 0 ? `$${originalPrice.toFixed(2)}` : 'Gratis'}
              </Text>
              {hasValidDiscount && (
                <>
                  <Text style={[styles.price, { 
                    color: colors.textSecondary, 
                    textDecorationLine: 'line-through', 
                    fontSize: 18 
                  }]}>
                    ${originalPrice.toFixed(2)}
                  </Text>
                  <Text style={{ 
                    color: '#ef4444', 
                    fontSize: 16, 
                    fontWeight: '600' 
                  }}>
                    -{discountPercent}%
                  </Text>
                </>
              )}
            </View>
          </View>
          
          <TouchableOpacity
            style={[
              styles.enrollButton,
              { 
                backgroundColor: isEnrolled ? '#10b981' : colors.primary,
                opacity: enrolling ? 0.7 : 1
              }
            ]}
            onPress={isEnrolled ? startCourse : handleEnroll}
            disabled={enrolling}
          >
            {enrolling ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <>
                <Icon 
                  name={isEnrolled ? "play-circle" : "cart-plus"} 
                  size={20} 
                  color="#fff" 
                />
                <Text style={styles.enrollButtonText}>
                  {isEnrolled ? 'Continuar curso' : 'Inscribirse ahora'}
                </Text>
              </>
            )}
          </TouchableOpacity>
        </View>

        {/* Descripción */}
        <View style={[styles.descriptionSection, { backgroundColor: colors.card }]}>
          <Text style={[styles.sectionTitle, { color: colors.text }]}>
            Descripción del curso
          </Text>
          <Text style={[styles.description, { color: colors.textSecondary }]}>
            {course.description || "No hay descripción disponible para este curso."}
          </Text>
        </View>

        {/* Lecciones */}
        <View style={[styles.lessonsSection, { backgroundColor: colors.card }]}>
          <View style={styles.lessonsHeader}>
            <Text style={[styles.sectionTitle, { color: colors.text }]}>
              Lecciones del curso
            </Text>
            <Text style={[styles.lessonsCount, { color: colors.textSecondary }]}>
              {course.lessons?.length || 0} lecciones
            </Text>
          </View>
          
          {renderLessons()}
          
          {course.lessons?.length > 0 && !isEnrolled && course.price > 0 && (
            <View style={styles.previewNotice}>
              <Icon name="eye" size={20} color={colors.primary} />
              <Text style={[styles.previewText, { color: colors.text }]}>
                Vista previa de algunas lecciones. Inscríbete para ver el contenido completo.
              </Text>
            </View>
          )}
        </View>

        {/* Información del instructor */}
        <View style={[styles.instructorSection, { backgroundColor: colors.card }]}>
          <Text style={[styles.sectionTitle, { color: colors.text }]}>
            Instructor
          </Text>
          <View style={styles.instructorInfo}>
            <View style={[styles.instructorAvatar, { backgroundColor: colors.primary + '20' }]}>
              <Icon name="account" size={30} color={colors.primary} />
            </View>
            <View style={styles.instructorDetails}>
              <Text style={[styles.instructorName, { color: colors.text }]}>
                {course.adminName}
              </Text>
              <Text style={[styles.instructorEmail, { color: colors.textSecondary }]}>
                {course.adminEmail}
              </Text>
            </View>
          </View>
        </View>
      </ScrollView>

      {/* ✅ Modal del video usando VideoPlayer */}
      {renderVideoModal()}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  loadingText: {
    marginTop: 20,
    fontSize: 16,
  },
  errorContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  errorText: {
    fontSize: 18,
    fontWeight: '600',
    marginTop: 20,
    marginBottom: 30,
  },
  backButton: {
    paddingHorizontal: 30,
    paddingVertical: 12,
    borderRadius: 10,
  },
  backButtonText: {
    color: '#fff',
    fontWeight: '600',
    fontSize: 16,
  },
  headerContainer: {
    height: height * 0.35,
    position: 'relative',
  },
  thumbnail: {
    width: '100%',
    height: '100%',
  },
  gradient: {
    ...StyleSheet.absoluteFillObject,
  },
  headerOverlay: {
    ...StyleSheet.absoluteFillObject,
    paddingTop: 50,
    paddingHorizontal: 20,
  },
  backButtonHeader: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 20,
  },
  headerContent: {
    marginTop: 'auto',
    marginBottom: 30,
  },
  courseTitle: {
    fontSize: 28,
    fontWeight: '900',
    color: '#fff',
    marginBottom: 8,
    textShadowColor: 'rgba(0,0,0,0.8)',
    textShadowOffset: { width: 1, height: 1 },
    textShadowRadius: 5,
  },
  courseSubtitle: {
    fontSize: 16,
    color: '#e5e7eb',
    opacity: 0.9,
  },
  infoSection: {
    marginTop: -20,
    marginHorizontal: 20,
    padding: 20,
    borderRadius: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 8,
    elevation: 4,
  },
  infoGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: 15,
  },
  infoItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  infoLabel: {
    fontSize: 14,
    fontWeight: '500',
  },
  pricingSection: {
    marginHorizontal: 20,
    marginTop: 15,
    padding: 20,
    borderRadius: 16,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 8,
    elevation: 4,
  },
  priceLabel: {
    fontSize: 14,
    marginBottom: 4,
  },
  price: {
    fontSize: 32,
    fontWeight: '900',
  },
  enrollButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 24,
    paddingVertical: 14,
    borderRadius: 12,
  },
  enrollButtonText: {
    color: '#fff',
    fontWeight: '700',
    fontSize: 16,
  },
  descriptionSection: {
    marginHorizontal: 20,
    marginTop: 15,
    padding: 20,
    borderRadius: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 8,
    elevation: 4,
  },
  sectionTitle: {
    fontSize: 20,
    fontWeight: '800',
    marginBottom: 16,
  },
  description: {
    fontSize: 16,
    lineHeight: 24,
  },
  lessonsSection: {
    marginHorizontal: 20,
    marginTop: 15,
    marginBottom: 20,
    padding: 20,
    borderRadius: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 8,
    elevation: 4,
  },
  lessonsHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 20,
  },
  lessonsCount: {
    fontSize: 14,
    fontWeight: '600',
  },
  lessonCard: {
    padding: 16,
    borderRadius: 12,
    marginBottom: 12,
  },
  lessonHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 15,
  },
  lessonNumber: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#3b82f6',
    justifyContent: 'center',
    alignItems: 'center',
  },
  lessonNumberText: {
    color: '#fff',
    fontWeight: 'bold',
    fontSize: 16,
  },
  lessonInfo: {
    flex: 1,
  },
  lessonTitle: {
    fontSize: 16,
    fontWeight: '600',
    marginBottom: 4,
  },
  lessonDescription: {
    fontSize: 14,
    marginBottom: 8,
    lineHeight: 20,
  },
  lessonMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  lessonMetaText: {
    fontSize: 13,
    fontWeight: '500',
  },
  youtubeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 0, 0, 0.1)',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    gap: 3,
    marginLeft: 5,
  },
  youtubeBadgeText: {
    color: '#FF0000',
    fontSize: 11,
    fontWeight: '600',
  },
  metaIcon: {
    marginLeft: 12,
  },
  noLessons: {
    padding: 30,
    borderRadius: 12,
    alignItems: 'center',
  },
  noLessonsText: {
    fontSize: 16,
    fontWeight: '600',
    marginTop: 15,
    textAlign: 'center',
  },
  previewNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 15,
    borderRadius: 10,
    backgroundColor: 'rgba(59, 130, 246, 0.1)',
    marginTop: 20,
  },
  previewText: {
    flex: 1,
    fontSize: 14,
    lineHeight: 20,
  },
  instructorSection: {
    marginHorizontal: 20,
    marginBottom: 30,
    padding: 20,
    borderRadius: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 8,
    elevation: 4,
  },
  instructorInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 15,
  },
  instructorAvatar: {
    width: 60,
    height: 60,
    borderRadius: 30,
    justifyContent: 'center',
    alignItems: 'center',
  },
  instructorDetails: {
    flex: 1,
  },
  instructorName: {
    fontSize: 18,
    fontWeight: '700',
    marginBottom: 4,
  },
  instructorEmail: {
    fontSize: 14,
  },
  // Estilos del modal de video
  videoModalContainer: {
    flex: 1,
    backgroundColor: '#000',
  },
  videoHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingTop: 60,
    paddingBottom: 20,
    backgroundColor: '#000',
  },
  closeVideoButton: {
    marginRight: 15,
    padding: 5,
  },
  videoTitleContainer: {
    flex: 1,
  },
  videoTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: '#fff',
  },
  videoSubtitle: {
    fontSize: 14,
    color: '#aaa',
    marginTop: 2,
  },
  videoPlayerContainer: {
    width: '100%',
    height: height * 0.35,
    backgroundColor: '#000',
  },
  videoPlayer: {
    width: '100%',
    height: '100%',
  },
  videoDetails: {
    flex: 1,
    backgroundColor: '#1a1a1a',
    padding: 20,
  },
  lessonDetailTitle: {
    fontSize: 22,
    fontWeight: '700',
    marginBottom: 15,
  },
  lessonDetailDescription: {
    fontSize: 16,
    lineHeight: 24,
    marginBottom: 20,
  },
  videoInfo: {
    backgroundColor: 'rgba(255,255,255,0.05)',
    padding: 15,
    borderRadius: 10,
    marginBottom: 20,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 10,
  },
  infoText: {
    fontSize: 15,
  },
});